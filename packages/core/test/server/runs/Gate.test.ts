import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  admit,
  DEFAULT_PREFERENCES,
  type HoldReason,
  literal,
  ME_GRANT,
  QuotaWindow,
  type Rule,
  type Run,
  TargetUnreachable,
  type Workspace,
} from "@daive/sdk/contracts"
import { type ActionKind, RunFailed, type RunScope, type TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Option, Stream, SubscriptionRef } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { gateStateOf } from "../../../src/server/runs/domain/gate.ts"
import { holdOf } from "../../../src/server/runs/domain/runRecord.ts"
import {
  Gate,
  Launcher,
  REPLAN_AFTER_MS,
  RUNS_FOLDER,
  RunStore,
} from "../../../src/server/runs/index.ts"
import { Quota } from "../../../src/server/sessions/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import { eventually, keyOf } from "../../helpers.ts"
import {
  launch,
  onDisk,
  requestFor,
  runsApp,
  runWhen,
  seen,
  waitStatus,
  withHome,
  workspaceAt,
} from "./runsKit.ts"

const ME = { _tag: "Me" } as const

/** The world of an issue tracker the tests move: bodies, and the issues that do not answer. */
interface Tracker {
  readonly bodies: Map<string, string>
  readonly silent: Set<string>
}

const tracker = (): Tracker => ({ bodies: new Map(), silent: new Set() })

/** An issue: its body is read from `world`; one in `world.silent` does not answer. */
const issueKind = (world: Tracker): TargetKind<{ readonly id: string }> => ({
  kind: "issue",
  label: literal("Issue"),
  plural: literal("Issues"),
  trust: "own",
  fields: {
    body: { type: "text", label: literal("Body"), description: "Its body.", trust: "own" },
  },
  identify: ({ id }) => ({ id, label: `#${id}`, title: id, url: null, href: null, name: id }),
  values: ({ id }) => ({ body: world.bodies.get(id) ?? `the body of ${id}` }),
  resolve: (id) =>
    world.silent.has(id)
      ? Effect.fail(new TargetUnreachable({ message: literal("The tracker did not answer.") }))
      : Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace: "api" }),
})

/**
 * What the bodies of the runs wait for: each run works until the test lets it end (`release`).
 */
const releases = () => {
  const gates = new Map<string, Deferred.Deferred<void>>()
  const gateOf = (id: string) => {
    const found = gates.get(id)
    if (found !== undefined) return found
    const made = Deferred.makeUnsafe<void>()
    gates.set(id, made)
    return made
  }
  return {
    body: ((scope) => Deferred.await(gateOf(scope.run.id))) satisfies ActionKind["start"],
    release: (id: string) => Deferred.succeed(gateOf(id), undefined),
  }
}

/** An action on an issue: `work` reads, `write` changes the files of its folder. */
const onIssue = (name: string, patch: Partial<ActionDef> = {}): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [{ name: "body", type: "text", label: literal("Body") }],
  outputs: [],
  bindings: [{ kind: "acme.issue", inputs: { body: { from: "target", field: "body" } } }],
  effects: "read",
  issues: [],
  ...patch,
})

/**
 * Registers the issue kind and the actions `work`, `write` and `only` (one run at a time on an
 * issue: `exclusive`), whose runs work until released.
 */
const registerAcme = (world: Tracker, body: ActionKind["start"]) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("acme", issueKind(world))
    yield* catalog.registerActionKind("acme", {
      kind: "acme",
      label: literal("Acme"),
      definitions: Stream.concat(
        Stream.make([
          onIssue("work"),
          onIssue("write", { effects: "local" }),
          onIssue("only", { exclusive: true }),
        ]),
        Stream.never,
      ),
      start: body,
    })
  })

const issue = (id: string) => ({ kind: "acme.issue", id })

/** Registers the kind `chat`, whose every run opens a session of Claude, and its action `ask`. */
const registerChat = (body: ActionKind["start"]) =>
  Effect.flatMap(Catalog, (catalog) =>
    catalog.registerActionKind("acme", {
      kind: "chat",
      label: literal("Chat"),
      alwaysOpensSession: true,
      definitions: Stream.concat(Stream.make([onIssue("ask")]), Stream.never),
      start: body,
    }),
  )

/** My launch of `<kind>:<name>` (`acme` unless said) on the issue `id`, as the dialog plans it. */
const mine = (workspaces: ReadonlyArray<Workspace>, name: string, id: string, kind = "acme") =>
  Effect.gen(function* () {
    const request = yield* requestFor({ kind, name }, [issue(id)], workspaces)
    return yield* launch((yield* Launcher).launch(request, ME))
  })

const ruleOf = (name: string, kind = "acme"): Rule => ({
  id: "r-1",
  name: "On a new issue",
  enabled: true,
  on: ["acme.issue.opened"],
  where: {},
  subject: { kind, name },
  inputs: {},
  owner: "core",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: { at: 0, saw: null },
})

/** A rule's launch of `acme:<name>` alone, on the issue `id`, for the event `event`. */
const alone = (name: string, id: string, event: string) =>
  Effect.flatMap(Launcher, (launcher) =>
    launch(launcher.launchByRule(ruleOf(name), { event, depth: 1, target: issue(id) })),
  )

/** A rule's launch of `chat:ask` alone, on the issue `id`: it opens a session of Claude. */
const aloneChat = (id: string, event: string) =>
  Effect.flatMap(Launcher, (launcher) =>
    launch(launcher.launchByRule(ruleOf("ask", "chat"), { event, depth: 1, target: issue(id) })),
  )

/** Why the gate holds the run `id` now; none when it may start. */
const reasonsOf = (id: string) =>
  Effect.gen(function* () {
    const view = Option.getOrThrow(yield* Stream.runHead((yield* Gate).view))
    return admit(view.state, Date.now()).held.get(id) ?? []
  })

/** The run `id` once the gate holds it for reasons that pass `when`. */
const heldFor = (id: string, when: (reasons: ReadonlyArray<HoldReason>) => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 200; i++) {
      const reasons = yield* reasonsOf(id)
      if (when(reasons)) return reasons
      yield* Effect.sleep("25 millis")
    }
    throw new Error(
      `the run ${id} is not held as expected: ${JSON.stringify(yield* reasonsOf(id))}`,
    )
  })

const tags = (reasons: ReadonlyArray<HoldReason>) => reasons.map((reason) => reason._tag)

/** Sets the places of the queue and its pause. */
const queue = (runs: { readonly atOnce?: number; readonly paused?: boolean }) =>
  Effect.gen(function* () {
    const preferences = yield* Preferences
    yield* preferences.set({ runs: { ...(yield* preferences.get).runs, ...runs } })
  })

/** The run `id` as if it had waited in the queue longer than `REPLAN_AFTER_MS`. */
const aged = (id: string) =>
  Effect.flatMap(RunStore, (store) =>
    store.update(id, (run) =>
      run.hold === null
        ? run
        : { ...run, hold: { ...run.hold, since: run.hold.since - 2 * REPLAN_AFTER_MS } },
    ),
  )

/** A run of `acme:work` with `status`, as the store keeps it, and `patch`. */
const kept = (id: string, status: Run["status"], patch: Partial<Run> = {}): Run => ({
  id,
  subject: { kind: "acme", name: "work" },
  digest: "digest",
  label: literal("work"),
  targets: {},
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: ME,
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions: [],
  status,
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: status === "queued" ? holdOf({ createdAt: 2 }) : null,
  claims: { folder: "api", target: null, claude: true },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: 2,
  startedAt: status === "queued" ? null : 2,
  endedAt: null,
  updatedAt: 2,
  grant: ME_GRANT,
  request: {
    subject: { kind: "acme", name: "work" },
    targets: {},
    inputs: {},
    workspace: null,
    seen: "",
  },
  inputs: [],
  outputs: {},
  fromParent: null,
  page: null,
  checks: null,
  outputForm: null,
  declared: null,
  ...patch,
})

/** The runs app on a home whose folder `api` is the workspace's. */
const withApp = <A, E>(
  test: (home: string, workspaces: ReadonlyArray<Workspace>) => Effect.Effect<A, E, never>,
) => withHome((home, folder) => test(home, [workspaceAt("api", folder)]))

describe("the queue's gate", () => {
  it.live("holds the fifth run for a place, and starts it when one ends", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        const first = []
        for (const id of ["1", "2", "3", "4"]) {
          const launched = yield* mine(workspaces, "work", id)
          assert.strictEqual(launched.outcome, "started")
          first.push(launched.run as Run)
        }
        for (const run of first) yield* waitStatus(run.id, "running")

        const fifth = yield* mine(workspaces, "work", "5")
        assert.strictEqual(fifth.outcome, "held")
        const held = fifth.run as Run
        assert.strictEqual(held.status, "queued")
        // What I want of it is written; why it waits is not.
        assert.isNotNull(held.hold)
        assert.deepStrictEqual(yield* reasonsOf(held.id), [
          { _tag: "Slot", working: 4, atOnce: 4, alone: false },
        ])

        yield* release(first[0]?.id ?? "")
        const started = yield* waitStatus(held.id, "running")
        assert.isNull(started.hold)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("puts a run of mine after my last, a run that starts alone at the end; I move them", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* queue({ paused: true })
        const ruled = (yield* alone("work", "1", "ev-1")).run as Run
        const one = (yield* mine(workspaces, "work", "2")).run as Run
        const later = (yield* alone("work", "3", "ev-2")).run as Run
        const two = (yield* mine(workspaces, "work", "4")).run as Run
        const gate = yield* Gate
        const orderNow = Effect.gen(function* () {
          const view = Option.getOrThrow(yield* Stream.runHead(gate.view))
          return admit(view.state, Date.now()).order
        })
        assert.deepStrictEqual(yield* orderNow, [one.id, two.id, ruled.id, later.id])
        assert.deepStrictEqual(tags(yield* reasonsOf(one.id)), ["Paused"])

        // Every queued run the launcher made carries what I want of it.
        const store = yield* RunStore
        for (const run of [ruled, one, later, two])
          assert.isNotNull((yield* store.get(run.id)).hold)

        yield* gate.move([later.id], { _tag: "First" })
        yield* gate.move([two.id], { _tag: "Before", run: one.id })
        assert.deepStrictEqual(yield* orderNow, [later.id, two.id, one.id, ruled.id])
        const gone = yield* Effect.flip(gate.move([two.id], { _tag: "After", run: "run-gone" }))
        assert.strictEqual(keyOf(gone.message), "core.queue.moveChanged")

        // A rule's firing launched twice is one run.
        assert.strictEqual(((yield* alone("work", "1", "ev-1")).run as Run).id, ruled.id)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("a run stopped before it started never starts", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* queue({ paused: true })
        const run = (yield* mine(workspaces, "work", "1")).run as Run
        assert.deepStrictEqual(tags(yield* reasonsOf(run.id)), ["Paused"])
        yield* (yield* Launcher).stop(run.id)
        yield* queue({ paused: false })
        yield* Effect.sleep("100 millis")
        const stopped = yield* (yield* RunStore).get(run.id)
        assert.deepStrictEqual(
          [stopped.status, stopped.startedAt, stopped.sessions, stopped.hold],
          ["cancelled", null, [], null],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("keeps the queue across a restart; a run it cut keeps its folder", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      return Effect.gen(function* () {
        const [cut, waits, reads] = yield* Effect.gen(function* () {
          yield* registerAcme(world, body)
          yield* queue({ atOnce: 1 })
          const cut = (yield* mine(workspaces, "write", "1")).run as Run
          yield* waitStatus(cut.id, "running")
          const waits = (yield* mine(workspaces, "write", "2")).run as Run
          const reads = (yield* mine(workspaces, "work", "3")).run as Run
          assert.deepStrictEqual(yield* reasonsOf(waits.id), [
            { _tag: "Folder", folder: "api", run: cut.id },
            { _tag: "Slot", working: 1, atOnce: 1, alone: false },
          ])
          assert.deepStrictEqual(tags(yield* reasonsOf(reads.id)), ["Slot"])
          yield* onDisk(home, cut.id, (it) => it.status === "running")
          return [
            cut,
            yield* onDisk(home, waits.id, (it) => it.hold !== null),
            yield* onDisk(home, reads.id, (it) => it.hold !== null),
          ] as const
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)

        yield* Effect.gen(function* () {
          const store = yield* RunStore
          // Cut by the restart; the queue as it was, its ranks kept.
          assert.strictEqual((yield* store.get(cut.id)).status, "interrupted")
          const back = yield* store.get(waits.id)
          assert.deepStrictEqual([back.status, back.hold?.rank], ["queued", waits.hold?.rank])
          yield* registerAcme(world, body)
          // The cut run takes no place: the read starts. Its folder stays its own.
          yield* waitStatus(reads.id, "running")
          assert.deepStrictEqual(tags(yield* reasonsOf(waits.id)), ["Folder", "Slot"])

          // Stopped, the cut run gives its folder back; the read ends, and the write goes.
          yield* (yield* Launcher).stop(cut.id)
          yield* release(reads.id)
          yield* waitStatus(waits.id, "running")
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      })
    }),
  )

  it.live("ends with its call, cut by a restart, a run a session's tool left in the queue", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        const waits = yield* Effect.gen(function* () {
          yield* registerAcme(world, body)
          yield* queue({ paused: true })
          const run = (yield* mine(workspaces, "work", "1")).run as Run
          return yield* onDisk(home, run.id, (it) => it.hold !== null)
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
        const file = join(home, RUNS_FOLDER, `${waits.id}.json`)
        const kept = JSON.parse(readFileSync(file, "utf8"))
        const launchedBy = {
          _tag: "Session",
          session: "s-1",
          toolUse: "call-1",
          by: "claude",
          tool: "acme.tool",
        }
        writeFileSync(file, JSON.stringify({ ...kept, run: { ...kept.run, launchedBy } }))

        yield* Effect.gen(function* () {
          const run = yield* (yield* RunStore).get(waits.id)
          assert.deepStrictEqual([run.status, run.launchedBy], ["interrupted", launchedBy])
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      })
    }),
  )

  it.live("keeps a step queued when its parent waits and its kind can follow it again", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      /** A run of `flow` takes one step, `write` on the issue 2, once, and follows it. */
      const follow = (scope: RunScope) =>
        Effect.gen(function* () {
          // The kind's own wait: the flow waits on the world while its step waits for a place.
          yield* scope.wait({ id: "steps", reason: literal("Its step"), forMe: false })
          const child = yield* scope.children
            .launch({
              subject: { kind: "acme", name: "write" },
              targets: [issue("2")],
              inputs: {},
              place: "own",
              step: "write#1",
              once: true,
            })
            .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
          yield* Stream.runDrain(scope.children.follow(child.id))
          yield* scope.unwait("steps")
        })
      const registerFlow = (reattach: boolean) =>
        Effect.gen(function* () {
          const catalog = yield* Catalog
          yield* catalog.registerTargetKind("acme", issueKind(world))
          yield* catalog.registerActionKind("acme", {
            kind: "acme",
            label: literal("Acme"),
            definitions: Stream.concat(
              Stream.make([onIssue("flow"), onIssue("write", { effects: "local" })]),
              Stream.never,
            ),
            start: (scope) => (scope.run.subject.name === "flow" ? follow(scope) : body(scope)),
            ...(reattach ? { reattach: follow } : {}),
          })
        })
      const stepsOf = (parent: string) =>
        Effect.map(
          Effect.flatMap(RunStore, (store) => SubscriptionRef.get(store.runs)),
          (runs) => [...runs.values()].filter((run) => run.parent === parent),
        )
      return Effect.gen(function* () {
        const [holder, flow, step] = yield* Effect.gen(function* () {
          yield* registerFlow(true)
          // Another family holds the folder `api`: the step of the flow waits for it.
          const holder = (yield* mine(workspaces, "write", "1")).run as Run
          yield* waitStatus(holder.id, "running")
          const flow = (yield* mine(workspaces, "flow", "3")).run as Run
          const [step] = yield* eventually(stepsOf(flow.id), (found) => found.length === 1)
          if (step === undefined) throw new Error("no step")
          yield* waitStatus(flow.id, "waiting")
          yield* heldFor(step.id, (reasons) => tags(reasons).includes("Folder"))
          yield* onDisk(home, holder.id, (it) => it.status === "running")
          yield* onDisk(home, flow.id, (it) => it.status === "waiting")
          yield* onDisk(home, step.id, (it) => it.status === "queued")
          return [holder, flow, step] as const
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)

        yield* Effect.gen(function* () {
          const store = yield* RunStore
          const stored = (id: string) => store.get(id)
          // Before its kind is back: the flow waits to be followed, its step waits in the queue.
          assert.deepStrictEqual(
            [(yield* stored(flow.id)).status, (yield* stored(step.id)).status],
            ["waiting", "queued"],
          )
          yield* registerFlow(true)
          // Followed again: it takes its step back, never a second, which still waits for `api`.
          yield* heldFor(step.id, (reasons) => tags(reasons).includes("Folder"))
          assert.deepStrictEqual(
            [(yield* stored(flow.id)).status, (yield* stored(step.id)).status],
            ["waiting", "queued"],
          )
          assert.deepStrictEqual(
            (yield* stepsOf(flow.id)).map((run) => run.id),
            [step.id],
          )
          // The folder given back, the step starts, and the flow ends with it.
          yield* (yield* Launcher).stop(holder.id)
          yield* waitStatus(step.id, "running")
          yield* release(step.id)
          assert.strictEqual((yield* waitStatus(flow.id, "succeeded")).status, "succeeded")
          assert.lengthOf(yield* stepsOf(flow.id), 1)
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      })
    }),
  )

  it.live("cuts a step queued when its parent cannot be followed again, with it", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      const stepsOf = (parent: string) =>
        Effect.map(
          Effect.flatMap(RunStore, (store) => SubscriptionRef.get(store.runs)),
          (runs) => [...runs.values()].filter((run) => run.parent === parent),
        )
      const register = Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind(world))
        yield* catalog.registerActionKind("acme", {
          kind: "acme",
          label: literal("Acme"),
          definitions: Stream.concat(
            Stream.make([onIssue("flow"), onIssue("write", { effects: "local" })]),
            Stream.never,
          ),
          start: (scope) =>
            scope.run.subject.name === "flow"
              ? Effect.gen(function* () {
                  yield* scope.wait({ id: "steps", reason: literal("Its step"), forMe: false })
                  const child = yield* scope.children
                    .launch({
                      subject: { kind: "acme", name: "write" },
                      targets: [issue("2")],
                      inputs: {},
                      place: "own",
                      step: "write#1",
                    })
                    .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
                  yield* Stream.runDrain(scope.children.follow(child.id))
                })
              : body(scope),
        })
      })
      return Effect.gen(function* () {
        const [flow, step] = yield* Effect.gen(function* () {
          yield* register
          const holder = (yield* mine(workspaces, "write", "1")).run as Run
          yield* waitStatus(holder.id, "running")
          const flow = (yield* mine(workspaces, "flow", "3")).run as Run
          const [step] = yield* eventually(stepsOf(flow.id), (found) => found.length === 1)
          if (step === undefined) throw new Error("no step")
          yield* waitStatus(flow.id, "waiting")
          yield* onDisk(home, flow.id, (it) => it.status === "waiting")
          yield* onDisk(home, step.id, (it) => it.status === "queued")
          return [flow, step] as const
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)

        yield* Effect.gen(function* () {
          const store = yield* RunStore
          // Back with no way to follow the flow again: it is cut, and its step with it.
          yield* register
          const cut = yield* waitStatus(flow.id, "interrupted")
          const stepCut = yield* waitStatus(step.id, "interrupted")
          assert.deepStrictEqual(
            [keyOf(cut.error), keyOf(stepCut.error), (yield* store.get(step.id)).status],
            ["core.run.interruptedByRestart", "core.run.interruptedByRestart", "interrupted"],
          )
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      })
    }),
  )

  it.live("tries a target that does not answer again later, then waits for my Retry", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* queue({ paused: true })
        const run = (yield* mine(workspaces, "work", "9")).run as Run
        yield* aged(run.id)
        world.silent.add("9")
        yield* queue({ paused: false })
        const store = yield* RunStore
        for (const tries of [1, 2]) {
          const later = yield* runWhen(run.id, (it) => it.hold?.tries === tries)
          assert.deepStrictEqual(tags(yield* reasonsOf(run.id)), ["Later"])
          assert.isAbove(later.hold?.notBefore ?? 0, Date.now())
          assert.strictEqual(later.status, "queued")
          // Its hour comes at once here.
          yield* store.update(run.id, (it) =>
            it.hold === null ? it : { ...it, hold: { ...it.hold, notBefore: null } },
          )
        }
        yield* runWhen(run.id, (it) => it.hold?.tries === 3)
        yield* heldFor(run.id, (reasons) => tags(reasons).includes("Unreachable"))
        // Nobody touched who launched it, nor what it may do.
        const kept = yield* store.get(run.id)
        assert.deepStrictEqual([kept.launchedBy, kept.grant], [ME, ME_GRANT])

        world.silent.delete("9")
        yield* (yield* Gate).setStart(run.id, { _tag: "InTurn" })
        yield* waitStatus(run.id, "running")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("holds a run of mine whose plan changed for my go-ahead, with what changed", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      const told = seen()
      return Effect.gen(function* () {
        world.bodies.set("7", "before")
        yield* registerAcme(world, body)
        yield* queue({ paused: true })
        const run = (yield* mine(workspaces, "work", "7")).run as Run
        yield* aged(run.id)
        world.bodies.set("7", "after")
        yield* queue({ paused: false })
        const asks = yield* runWhen(run.id, (it) => it.hold?.approval === true)
        assert.deepStrictEqual(
          [asks.status, asks.waitingForMe, keyOf(asks.hold?.note), asks.hold?.changes],
          [
            "queued",
            true,
            "core.queue.planChanged",
            [{ what: "body", before: "before", after: "after" }],
          ],
        )
        assert.deepStrictEqual(tags(yield* reasonsOf(run.id)), ["Approval"])
        assert.isTrue(told.notices.some((one) => one.kind === "run.waiting"))
        assert.notStrictEqual(asks.request.seen, run.request.seen)

        // Start now is not the way: Approve is.
        const gate = yield* Gate
        const now = yield* Effect.flip(gate.setStart(run.id, { _tag: "Now", over: true }))
        assert.strictEqual(keyOf(now.message), "core.queue.approveFirst")
        // What I saw is not what would run: nothing is approved.
        assert.deepStrictEqual(yield* gate.approve([{ id: run.id, seen: run.request.seen }]), [
          run.id,
        ])
        assert.deepStrictEqual(yield* gate.approve([{ id: run.id, seen: asks.request.seen }]), [])
        const started = yield* waitStatus(run.id, "running")
        assert.deepStrictEqual(
          [started.waitingForMe, started.grant.behind, started.inputs[0]?.value],
          [false, "me", "after"],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", told)), Effect.scoped)
    }),
  )

  it.live("starts a run that started alone on its new plan, asking nothing", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        world.bodies.set("8", "before")
        yield* registerAcme(world, body)
        yield* queue({ paused: true })
        const run = (yield* alone("work", "8", "ev-8")).run as Run
        yield* aged(run.id)
        world.bodies.set("8", "after")
        yield* queue({ paused: false })
        const started = yield* waitStatus(run.id, "running")
        assert.deepStrictEqual([started.inputs[0]?.value, started.grant.behind], ["after", "rule"])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it("counts a run a session of a live run launched as its step: it takes the place it lends", () => {
    // One place, taken by an agent whose session launched a run that it waits for.
    const preferences = { ...DEFAULT_PREFERENCES, runs: { ...DEFAULT_PREFERENCES.runs, atOnce: 1 } }
    const agent = kept("agent", "running", { sessions: ["s-1"] })
    const fromSession = (session: string) =>
      kept(`from-${session}`, "queued", {
        launchedBy: { _tag: "Session", session, toolUse: "call-1", by: "claude" },
      })
    const asked = fromSession("s-1")
    const runs = new Map([agent, asked].map((run) => [run.id, run]))
    const state = gateStateOf(runs, new Set(), ["acme"], preferences, 10)
    assert.strictEqual(state.runs.find((run) => run.id === asked.id)?.parent, agent.id)
    // A step of its family: its folder is its own, its place the one its parent lends.
    assert.strictEqual(admit(state, 10).start, asked.id)

    // A session no live run holds launched it: a root, which waits for a place and the folder.
    const other = fromSession("s-2")
    const alone = gateStateOf(
      new Map([agent, other].map((run) => [run.id, run])),
      new Set(),
      ["acme"],
      preferences,
      10,
    )
    assert.isNull(alone.runs.find((run) => run.id === other.id)?.parent)
    assert.deepStrictEqual(tags(admit(alone, 10).held.get(other.id) ?? []), ["Folder", "Slot"])
    // Its live run ended: a root again.
    const ended = new Map(
      [kept("agent", "succeeded", { sessions: ["s-1"], endedAt: 5 }), asked].map((run) => [
        run.id,
        run,
      ]),
    )
    assert.isNull(
      gateStateOf(ended, new Set(), ["acme"], preferences, 10).runs.find(
        (run) => run.id === asked.id,
      )?.parent,
    )
  })

  it.live("holds what opens a session while Claude's limit is reached, and nothing else", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      const kept = seen()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* registerChat(body)
        const quota = yield* Quota
        // Claude's limit reached for an hour, as last read.
        kept.claude.quotaReachedUntil = Date.now() + 3_600_000
        yield* quota.refresh
        const talk = (yield* mine(workspaces, "ask", "1", "chat")).run as Run
        const work = (yield* mine(workspaces, "work", "2")).run as Run
        assert.deepStrictEqual([talk.claims.claude, work.claims.claude], [true, false])
        yield* waitStatus(work.id, "running")
        assert.deepStrictEqual(tags(yield* heldFor(talk.id, (it) => it.length > 0)), ["Quota"])
        // The limit resets: it starts.
        kept.claude.quotaReachedUntil = null
        yield* quota.refresh
        yield* waitStatus(talk.id, "running")
        yield* release(work.id)
        yield* release(talk.id)
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("leaves the room to my work above the share: a rule waits, my launch goes", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      const kept = seen()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* registerChat(body)
        // The session's window is at 84 %, and nobody read it yet: the gate reads it for a rule.
        const window = (kind: QuotaWindow["kind"], utilization: number, resetsAt: number) =>
          new QuotaWindow({ kind, model: null, utilization, resetsAt })
        const resetsAt = Date.now() + 3_600_000
        kept.claude.quotaWindows = [
          window("session", 84, resetsAt),
          window("week", 38, resetsAt + 86_400_000),
        ]
        const rule = (yield* aloneChat("1", "ev-1")).run as Run
        assert.isTrue(rule.claims.claude)
        const reasons = yield* heldFor(rule.id, (it) => it.length > 0)
        assert.deepStrictEqual(reasons, [
          { _tag: "Quota", resetsAt, yielding: { window: "session", utilization: 84 } },
        ])
        // Mine goes, and so does a rule that does not open Claude.
        const talk = (yield* mine(workspaces, "ask", "2", "chat")).run as Run
        yield* waitStatus(talk.id, "running")
        const work = (yield* alone("work", "3", "ev-3")).run as Run
        yield* waitStatus(work.id, "running")
        // I raise the share past it: the rule goes.
        const preferences = yield* Preferences
        const current = yield* preferences.get
        yield* preferences.set({ automations: { ...current.automations, quotaYieldAt: 90 } })
        yield* waitStatus(rule.id, "running")
        yield* release(rule.id)
        yield* release(talk.id)
        yield* release(work.id)
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("holds what starts alone until the time I chose, then lets it start by itself", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      const kept = seen()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* registerChat(body)
        const preferences = yield* Preferences
        const current = yield* preferences.get
        // "Hold automatic work" until a reset two seconds from now.
        const until = Date.now() + 2_000
        yield* preferences.set({ automations: { ...current.automations, pausedUntil: until } })
        const rule = (yield* aloneChat("1", "ev-1")).run as Run
        assert.deepStrictEqual(yield* heldFor(rule.id, (it) => it.length > 0), [
          { _tag: "Paused", only: "alone", until },
        ])
        // Mine goes.
        const talk = (yield* mine(workspaces, "ask", "2", "chat")).run as Run
        yield* waitStatus(talk.id, "running")
        // The hold expires by itself: the rule goes, the setting untouched.
        yield* waitStatus(rule.id, "running")
        assert.strictEqual((yield* preferences.get).automations.pausedUntil, until)
        yield* release(rule.id)
        yield* release(talk.id)
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("starts everything when the quota cannot be read, and never yields at 100", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body, release } = releases()
      const kept = seen()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* registerChat(body)
        kept.claude.quotaUnreadable = true
        const rule = (yield* aloneChat("1", "ev-1")).run as Run
        yield* waitStatus(rule.id, "running")
        const talk = (yield* mine(workspaces, "ask", "2", "chat")).run as Run
        yield* waitStatus(talk.id, "running")
        yield* release(rule.id)
        yield* release(talk.id)
        // Read, and at 99 %: a share of 100 never yields.
        kept.claude.quotaUnreadable = false
        kept.claude.quotaWindows = [
          new QuotaWindow({
            kind: "session",
            model: null,
            utilization: 99,
            resetsAt: Date.now() + 60_000,
          }),
        ]
        const preferences = yield* Preferences
        const current = yield* preferences.get
        yield* preferences.set({ automations: { ...current.automations, quotaYieldAt: 100 } })
        yield* (yield* Quota).refresh
        const again = (yield* aloneChat("4", "ev-4")).run as Run
        yield* waitStatus(again.id, "running")
        yield* release(again.id)
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("plans an exclusive run again after its wait without finding itself busy", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* queue({ paused: true })
        const run = (yield* mine(workspaces, "only", "5")).run as Run
        assert.isNotNull(run.claims.target)
        yield* aged(run.id)
        yield* queue({ paused: false })
        const started = yield* waitStatus(run.id, "running")
        assert.deepStrictEqual([started.status, started.error], ["running", null])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live(
    "admits again on its new folder a run started alone whose plan changed; Start now too",
    () =>
      withApp((home, workspaces) => {
        const world = tracker()
        const { body } = releases()
        return Effect.gen(function* () {
          yield* registerAcme(world, body)
          const holder = (yield* mine(workspaces, "write", "1")).run as Run
          yield* waitStatus(holder.id, "running")
          yield* queue({ paused: true })
          const store = yield* RunStore
          /** A run a rule launched alone on `id`, aged, admitted on an older plan: no folder. */
          const stale = (id: string, event: string) =>
            Effect.gen(function* () {
              world.bodies.set(id, "before")
              const run = (yield* alone("write", id, event)).run as Run
              yield* store.update(run.id, (it) => ({
                ...it,
                claims: { ...it.claims, folder: null },
              }))
              yield* aged(run.id)
              world.bodies.set(id, "after")
              return run
            })

          // Start now, risk-free on its old plan: planned again, it takes `api`, which another
          // family holds. It does not start; pressed again, I am told the risk.
          const pressed = yield* stale("8", "ev-8")
          const gate = yield* Gate
          yield* gate.setStart(pressed.id, { _tag: "Now", over: false })
          const replanned = yield* store.get(pressed.id)
          assert.deepStrictEqual(
            [replanned.status, replanned.claims.folder, replanned.inputs[0]?.value],
            ["queued", "api", "after"],
          )
          const risk = yield* Effect.flip(gate.setStart(pressed.id, { _tag: "Now", over: false }))
          assert.strictEqual(keyOf(risk.message), "core.queue.folderRisk")

          // The gate the same: planned again on `api`, it waits for the folder.
          const admitted = yield* stale("9", "ev-9")
          yield* queue({ paused: false })
          yield* heldFor(admitted.id, (reasons) => tags(reasons).includes("Folder"))
          assert.deepStrictEqual(
            [(yield* store.get(admitted.id)).status, (yield* store.get(pressed.id)).status],
            ["queued", "queued"],
          )
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      }),
  )

  it.live("starts a run now past its place, and past a folder only once I was told", () =>
    withApp((home, workspaces) => {
      const world = tracker()
      const { body } = releases()
      return Effect.gen(function* () {
        yield* registerAcme(world, body)
        yield* queue({ atOnce: 1 })
        const first = (yield* mine(workspaces, "write", "1")).run as Run
        yield* waitStatus(first.id, "running")
        const second = (yield* mine(workspaces, "write", "2")).run as Run
        yield* heldFor(second.id, (reasons) => tags(reasons).includes("Folder"))
        const gate = yield* Gate
        const risk = yield* Effect.flip(gate.setStart(second.id, { _tag: "Now", over: false }))
        assert.strictEqual(keyOf(risk.message), "core.queue.folderRisk")
        yield* gate.setStart(second.id, { _tag: "Now", over: true })
        const both = yield* waitStatus(second.id, "running")
        assert.strictEqual(both.status, "running")
        assert.strictEqual((yield* (yield* RunStore).get(first.id)).status, "running")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})
