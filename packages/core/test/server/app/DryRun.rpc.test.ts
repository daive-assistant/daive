import {
  type ActionDef,
  type CatalogSnapshot,
  LaunchMessages,
  type LaunchRequest,
  literal,
  NO_CHOICES,
  plan,
  type Rule,
  type Run,
  type RunSummary,
  ruleMatches,
  type Session,
  SessionsMessages,
  type Subject,
  subjectKey,
  type TargetLookup,
  type Workspace,
  type WouldDos,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  type Called,
  type OperationSpec,
  type OwnSession,
  RunFailed,
  sessionTool,
  type TargetKind,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Schema, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { RunLog } from "../../../src/server/runs/index.ts"
import { ToolRegistry } from "../../../src/server/sessions/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/**
 * A dry run over WebSocket, the real app on an ephemeral port, its Claude Code scripted. The test
 * registers, as the plugin `probe`, a kind of target, a kind of action that says it can run dry
 * (`probe`), one that does not (`plain`), a function that writes and a session tool that writes:
 * both count what they send, which a dry run must leave at 0.
 */
interface Sent {
  function: number
  tool: number
  /** How many times a write's `leaving` was run: a dry run never lets one leave. */
  leaving: number
  /** What the body's calls answered, in order. */
  called: Array<Called>
}

const thingKind = (workspace: string): TargetKind<{ readonly id: string }> => ({
  kind: "thing",
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({
    id,
    label: `thing#${id}`,
    title: `Thing ${id}`,
    url: null,
    href: null,
    name: `thing-${id}`,
  }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace }),
})

const THING = { kind: "probe.thing", id: "1" } as const

const definition = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "probe.thing" }],
  effects: "external",
  issues: [],
})

/** A write of `probe` on a thing: counted each time it leaves. */
const postFunction = (sent: Sent): OperationSpec<{ readonly id: string }> => ({
  id: "post",
  kind: "thing",
  label: literal("Post"),
  description: "Posts on a thing.",
  inputs: [],
  outputs: [],
  effect: "write",
  trust: "own",
  run: () =>
    Effect.sync(() => {
      sent.function += 1
      return {}
    }),
})

/** A session tool that writes: counted each time its handler runs. */
const postTool = (sent: Sent) =>
  sessionTool({
    name: "post",
    description: "Posts a note.",
    parameters: Schema.Struct({ text: Schema.String }),
    everywhere: true,
    writes: true,
    confirm: {
      preview: ({ text }) =>
        Effect.succeed({
          operation: "probe.post",
          label: literal("Post a note"),
          target: null,
          text,
          facts: [],
        }),
    },
    handler: () =>
      Effect.sync(() => {
        sent.tool += 1
        return { posted: true }
      }),
  })

/** Waits until `session` finished `count` turns. */
const turns = (session: OwnSession, count: number) =>
  session.watch.pipe(
    Stream.filter((entry) => entry.event._tag === "TurnFinished"),
    Stream.take(count),
    Stream.runDrain,
    Effect.orDie,
  )

/**
 * `all` calls the function twice (asked, then approved beforehand), then opens a session that
 * calls the tool and asks to run a command; `hold` waits, and its resume calls the function;
 * `child` launches `all` as its step; `child-plain` launches a step of `plain`.
 */
const probeKind = (sent: Sent): ActionKind => {
  const call = (scope: Parameters<ActionKind["start"]>[0], approved: boolean) =>
    Effect.flatMap(
      Effect.orDie(
        scope.call({
          function: "probe.post",
          inputs: {},
          leaving: Effect.sync(() => void sent.leaving++),
          ...(approved ? { approved } : {}),
        }),
      ),
      (called) => Effect.sync(() => void sent.called.push(called)),
    )
  const child = (scope: Parameters<ActionKind["start"]>[0], subject: Subject) =>
    Effect.gen(function* () {
      const step = yield* scope.children
        .launch({ subject, targets: [THING], inputs: {}, place: "parent", step: "step#1" })
        .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
      yield* scope.children.follow(step.id).pipe(Stream.runDrain)
    })
  return {
    kind: "probe",
    label: literal("Probe"),
    dryRuns: true,
    definitions: Stream.concat(
      Stream.make(["all", "hold", "child", "child-plain"].map(definition)),
      Stream.never,
    ),
    start: (scope) => {
      switch (scope.run.subject.name) {
        case "all":
          return Effect.gen(function* () {
            yield* call(scope, false)
            yield* call(scope, true)
            const session = yield* Effect.orDie(scope.openSession({ permissionMode: "auto" }))
            yield* Effect.orDie(session.send('call test_post {"text":"LGTM"}'))
            yield* turns(session, 1)
            yield* Effect.orDie(session.send("ask pnpm test"))
            yield* turns(session, 2)
          })
        case "hold":
          return Effect.never
        case "child":
          return child(scope, { kind: "probe", name: "all" })
        case "child-plain":
          return child(scope, { kind: "plain", name: "quick" })
        default:
          return Effect.void
      }
    },
    resume: (scope) => call(scope, false),
  }
}

/** A kind that does not say it can run dry. */
const plainKind: ActionKind = {
  kind: "plain",
  label: literal("Plain"),
  definitions: Stream.concat(Stream.make([definition("quick")]), Stream.never),
  start: () => Effect.void,
}

const registerProbe = (workspace: string, sent: Sent) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    yield* catalog.registerActionKind("probe", probeKind(sent))
    yield* catalog.registerActionKind("plain", plainKind)
    yield* catalog.registerFunction("probe", postFunction(sent))
    yield* (yield* ToolRegistry).register("test", postTool(sent))
  })

/** A fresh `<root>/home`, with the repository `api` in the person's home folder. */
const withHome = <A, E, R>(test: (home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-dry-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* test(`${root}/home`)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The app on `home`, its workspace `api` added when it is not there yet, and `probe`. */
const onApp = <A, E, R>(home: string, sent: Sent, test: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const listed = yield* first(client.WatchWorkspaces())
    const id = listed[0]?.id ?? (yield* client.AddWorkspace({ path: "~/api" })).id
    yield* registerProbe(id, sent)
    return yield* test
  }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)

const fresh = (): Sent => ({ function: 0, tool: 0, leaving: 0, called: [] })

/** The request the launch dialog would send for `subject` on the thing, as a dry run. */
const dryRunOf = (subject: Subject) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [THING] })
    const workspaces: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces())
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return { ...planned.request, shadow: true } satisfies LaunchRequest
  })

const ended = (run: Run) =>
  run.status === "succeeded" || run.status === "failed" || run.status === "cancelled"

/** The run `id` once `when` holds of it. */
const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchRun({ id }), when))

/** What the run `id` and its steps held, once `when` holds of it. */
const heldWhen = (id: string, when: (held: WouldDos) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchWouldDos({ run: id }), when))

describe("a dry run, launched from the launch dialog", () => {
  it.live("holds what would leave at every door, approved beforehand too, and sends nothing", () =>
    withHome((home) => {
      const sent = fresh()
      return onApp(
        home,
        sent,
        Effect.gen(function* () {
          const client = yield* coreClient
          const { run } = yield* client.Launch({
            request: yield* dryRunOf({ kind: "probe", name: "all" }),
          })
          assert.isTrue(run.shadow)
          const done = yield* runWhen(run.id, ended)
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.isTrue(done.grant.shadow)

          // Nothing left: neither the function, approved or not, nor the tool.
          assert.strictEqual(sent.function, 0)
          assert.strictEqual(sent.tool, 0)
          assert.strictEqual(sent.leaving, 0)
          assert.deepStrictEqual(
            sent.called.map((one) => [one.sent, Object.keys(one.outputs).length]),
            [
              [false, 0],
              [false, 0],
            ],
          )
          assert.strictEqual(sent.called[0]?.preview?.operation, "probe.post")

          // Four held, in the order held, each at its door.
          const held = yield* heldWhen(run.id, (it) => it.items.length >= 4)
          assert.deepStrictEqual(
            held.items.map((one) => [one.id, one.door, one.name]),
            [
              [`${run.id}#1`, "function", "probe.post"],
              [`${run.id}#2`, "function", "probe.post"],
              [`${run.id}#3`, "tool", "test.post"],
              [`${run.id}#4`, "claude", "Bash"],
            ],
          )
          assert.strictEqual(held.items[2]?.preview?.text, "LGTM")
          assert.deepStrictEqual(held.items[3]?.asked, {
            input: '{"command":"pnpm test"}',
            cut: false,
          })
          assert.strictEqual(held.dropped, 0)

          // Its session asked before it acted, and its mode does not change.
          const [opened] = done.sessions
          const sessions = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === opened),
          )
          const session = sessions.find((one) => one.id === opened)
          assert.strictEqual(session?.permissionMode, "default")
          assert.isTrue(session?.grant.shadow)
          const refused = yield* Effect.flip(
            client.SetSessionOptions({ id: opened ?? "", options: { permissionMode: "auto" } }),
          )
          assert.deepStrictEqual<unknown>(refused.message, SessionsMessages.text("dryRunMode"))

          // The log says each function's write was not sent.
          const log = yield* (yield* RunLog).read(run.id)
          assert.include(log, "write probe.post on thing#1: dry run, not sent")
          assert.notInclude(log, "confirmed")

          // Listed as a dry run, so that it never reads as a real one.
          const listed = yield* first(
            client.WatchRuns({ limit: 50 }),
            (all: ReadonlyArray<RunSummary>) => all.some((one) => one.id === run.id),
          )
          assert.isTrue(listed.find((one) => one.id === run.id)?.shadow)

          // What it made happen is marked, and fires no rule that would fire on it.
          const events = yield* (yield* Events).view({ root: run.id })
          assert.isAbove(events.events.length, 0)
          const rule: Rule = {
            id: "r-1",
            name: "On a run",
            enabled: true,
            on: ["core.run.succeeded"],
            where: {},
            subject: { kind: "plain", name: "quick" },
            inputs: {},
            owner: "core",
            since: 0,
            createdAt: 0,
            updatedAt: 0,
            allowed: { at: 0, saw: null },
          }
          for (const event of events.events) {
            assert.isTrue(event.scope?.shadow, event.name)
            assert.isFalse(ruleMatches(rule, event), event.name)
          }
          const succeeded = events.events.find((one) => one.name === "core.run.succeeded")
          assert.isDefined(succeeded)
          if (succeeded !== undefined) {
            const { shadow: _shadow, ...live } = succeeded.scope ?? {}
            assert.isTrue(ruleMatches(rule, { ...succeeded, scope: live }))
          }
        }),
      )
    }),
  )

  it.live("is refused for a kind that does not say it can run dry", () =>
    withHome((home) =>
      onApp(
        home,
        fresh(),
        Effect.gen(function* () {
          const client = yield* coreClient
          const refused = yield* Effect.flip(
            client.Launch({ request: yield* dryRunOf({ kind: "plain", name: "quick" }) }),
          )
          assert.deepStrictEqual<unknown>(refused.message, LaunchMessages.text("dryRunRefused"))
          const runs = yield* first(client.WatchRuns({ limit: 50 }))
          assert.lengthOf(runs, 0)
        }),
      ),
    ),
  )

  it.live(
    "makes its steps dry runs too, held under it; a step of a kind that cannot fails it",
    () =>
      withHome((home) => {
        const sent = fresh()
        return onApp(
          home,
          sent,
          Effect.gen(function* () {
            const client = yield* coreClient
            const { run } = yield* client.Launch({
              request: yield* dryRunOf({ kind: "probe", name: "child" }),
            })
            const done = yield* runWhen(run.id, ended)
            assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
            const held = yield* heldWhen(run.id, (it) => it.items.length >= 4)
            assert.lengthOf(held.items, 4)
            const [step] = new Set(held.items.map((one) => one.run))
            assert.notStrictEqual(step, run.id)
            const child = yield* runWhen(step ?? "", () => true)
            assert.isTrue(child.grant.shadow)
            assert.strictEqual(child.parent, run.id)
            assert.strictEqual(sent.function + sent.tool, 0)

            const { run: plain } = yield* client.Launch({
              request: yield* dryRunOf({ kind: "probe", name: "child-plain" }),
            })
            const failed = yield* runWhen(plain.id, ended)
            assert.strictEqual(failed.status, "failed")
            assert.deepStrictEqual(
              failed.error,
              LaunchMessages.text("dryRunStepRefused", { action: "plain:quick" }),
            )
          }),
        )
      }),
  )

  it.live("stays a dry run once Daive restarted: its resume holds what it writes", () =>
    withHome((home) =>
      Effect.gen(function* () {
        const before = fresh()
        const id = yield* onApp(
          home,
          before,
          Effect.gen(function* () {
            const client = yield* coreClient
            const { run } = yield* client.Launch({
              request: yield* dryRunOf({ kind: "probe", name: "hold" }),
            })
            yield* runWhen(run.id, (it) => it.status === "running")
            return run.id
          }),
        )
        const after = fresh()
        yield* onApp(
          home,
          after,
          Effect.gen(function* () {
            const client = yield* coreClient
            const back = yield* runWhen(id, (it) => it.status === "interrupted")
            assert.isTrue(back.grant.shadow)
            yield* client.ResumeRun({ id })
            const done = yield* runWhen(id, ended)
            assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
            assert.strictEqual(after.function, 0)
            assert.isFalse(after.called[0]?.sent)
            const held = yield* heldWhen(id, (it) => it.items.length >= 1)
            assert.deepStrictEqual(
              held.items.map((one) => one.door),
              ["function"],
            )
          }),
        )
      }),
    ),
  )
})
