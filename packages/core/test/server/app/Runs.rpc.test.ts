import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  type ActionDef,
  Allow,
  type Behind,
  type CatalogSnapshot,
  literal,
  NO_CHOICES,
  type Notification,
  type OperationPreview,
  type PermissionMode,
  PluginManifest,
  plan,
  type Rule,
  type Run,
  type RunFilter,
  type RunSummary,
  type Session,
  type Subject,
  subjectKey,
  type TargetLookup,
  type Text,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  RunFailed,
  RunInterrupted,
  type RunScope,
  Sessions,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import {
  Context,
  Deferred,
  Effect,
  Fiber,
  FileSystem,
  Option,
  Queue,
  Redacted,
  Stream,
} from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { Redactor } from "../../../src/server/platform/index.ts"
import { PluginEnvFactory } from "../../../src/server/plugins/index.ts"
import { Launcher, RunRetention, RunStore } from "../../../src/server/runs/index.ts"
import { Secrets } from "../../../src/server/settings/index.ts"
import { coreClient, HeldSessions, Scripted, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf, tasksWhen } from "../../helpers.ts"
import { keptAlone } from "../../ruleKit.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { git, makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories, and two apps in some tests: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** The core's client, as the web interface holds it. */
type Client = Effect.Success<typeof coreClient>

/** What a test gets: the client, the workspace `api` and its folder, Daive's home. */
interface Ctx {
  readonly client: Client
  readonly workspace: string
  readonly folder: string
  readonly home: string
}

/**
 * The real app on a temporary home, its Claude Code scripted, with the repository `api` of the
 * person's home folder added as a workspace. Runs of the test's kind `acme` are launched on it.
 */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-runs-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      const all: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces(), (it) =>
        it.some((one) => one.id === id),
      )
      const folder = all.find((one) => one.id === id)?.path ?? ""
      return yield* test({ client, workspace: id, folder, home })
    }).pipe(Effect.provide(TestApp({ home })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** What a run of `acme:<name>` does. */
type Body = ActionKind["start"]

/** Every action of `acme`: on a workspace, an optional note in, an optional summary out. */
const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [{ name: "note", type: "string", label: literal("Note"), required: false }],
  outputs: [
    {
      name: "summary",
      type: "string",
      label: literal("Summary"),
      description: "What it did.",
      required: false,
    },
  ],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

/**
 * Registers the kind `acme` as a plugin's layer would: one action per body, its own `resume`,
 * `reattach` or `cancel` when the test gives them.
 */
const registerAcme = (
  bodies: Readonly<Record<string, Body>>,
  more: Partial<Pick<ActionKind, "resume" | "reattach" | "cancel" | "forget">> = {},
) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerActionKind("acme", {
      kind: "acme",
      label: literal("Acme"),
      definitions: Stream.concat(Stream.make(Object.keys(bodies).map(definitionOf)), Stream.never),
      start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
      ...more,
    })
  })

const acme = (name: string): Subject => ({ kind: "acme", name })

/** The name of the action a scope runs. */
const named = (scope: RunScope) => scope.run.subject.name

/** Launches `acme:<name>` on the workspace as the dialog would, planned as it plans. */
const launch = (ctx: Ctx, name: string, inputs: Readonly<Record<string, string>> = {}) =>
  Effect.gen(function* () {
    const { client } = ctx
    const subject = acme(name)
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: ctx.workspace }] })
    const workspaces: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces())
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { ...NO_CHOICES, inputs },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* client.Launch({ request: planned.request })
    return run.id
  })

/** The run `id` once `when` holds of it. */
const runWhen = (ctx: Ctx, id: string, when: (run: Run) => boolean = () => true) =>
  first(ctx.client.WatchRun({ id }), when).pipe(Effect.timeout("15 seconds"))

const statusIs =
  (...statuses: ReadonlyArray<Run["status"]>) =>
  (run: Run) =>
    statuses.includes(run.status)

/** The ids of the runs that pass `filter`, once `when` holds of them. */
const listed = (
  ctx: Ctx,
  filter: Omit<RunFilter, "limit"> & { readonly limit?: number },
  when: (ids: ReadonlyArray<string>) => boolean = () => true,
) =>
  first(ctx.client.WatchRuns({ limit: 50, ...filter }), (all: ReadonlyArray<RunSummary>) =>
    when(all.map((one) => one.id)),
  ).pipe(
    Effect.map((all) => all.map((one) => one.id)),
    Effect.timeout("10 seconds"),
  )

/** The core's notices about the run `id`. */
const noticesOf = (ctx: Ctx, id: string) =>
  Effect.map(first(ctx.client.WatchNotifications()), (all: ReadonlyArray<Notification>) =>
    all.filter((one) => one.key === `run:${id}`),
  )

/** The session `id`, a step's silent ones included. */
const sessionOf = (id: string) =>
  Effect.gen(function* () {
    return yield* Effect.orDie((yield* HeldSessions).get(id))
  })

const sorted = (ids: ReadonlyArray<string>) => [...ids].sort()

const PREVIEW: OperationPreview = {
  operation: "acme.post",
  label: literal("Post a note"),
  target: null,
  text: "Hello",
  facts: [],
}

describe("runs listed and followed", () => {
  it.live("lists, follows and filters runs as the runs page asks, and dismisses one", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        yield* registerAcme({
          ok: (scope) => scope.log("all good"),
          fails: () => Effect.fail(new RunFailed({ message: literal("It failed.") })),
          waits: (scope) =>
            Effect.andThen(
              scope.wait({ id: "form", reason: literal("A form"), forMe: true }),
              Effect.never,
            ),
          parent: (scope) =>
            Effect.gen(function* () {
              const child = yield* Effect.orDie(
                scope.children.launch({
                  subject: acme("ok"),
                  targets: [],
                  inputs: {},
                  place: "parent",
                  step: "ok#1",
                }),
              )
              yield* Stream.runDrain(scope.children.follow(child.id))
            }),
        })

        const ok = yield* launch(ctx, "ok")
        // Followed from where it is to its end.
        const seen = yield* client.WatchRun({ id: ok }).pipe(
          Stream.takeUntil((it) => it.status === "succeeded"),
          Stream.runCollect,
          Effect.timeout("10 seconds"),
        )
        assert.isTrue(seen.every((it) => it.id === ok))
        assert.strictEqual(seen.at(-1)?.status, "succeeded")
        const fails = yield* launch(ctx, "fails")
        yield* runWhen(ctx, fails, statusIs("failed"))
        const waits = yield* launch(ctx, "waits")
        yield* runWhen(ctx, waits, statusIs("waiting"))
        const parent = yield* launch(ctx, "parent")
        yield* runWhen(ctx, parent, statusIs("succeeded"))
        const [child] = yield* listed(ctx, { parent }, (ids) => ids.length === 1)
        if (child === undefined) return yield* Effect.die("no child")

        const everyone = sorted([ok, fails, waits, parent, child])
        assert.deepStrictEqual(sorted(yield* listed(ctx, {}, (ids) => ids.length === 5)), everyone)
        // Newest first, cut at the limit.
        const two = yield* first(client.WatchRuns({ limit: 2 }))
        assert.lengthOf(two, 2)
        assert.isAtLeast(two[0]?.createdAt ?? 0, two[1]?.createdAt ?? 0)
        assert.deepStrictEqual(yield* listed(ctx, { status: ["failed"] }), [fails])
        assert.deepStrictEqual(yield* listed(ctx, { subject: "acme:waits" }), [waits])
        assert.deepStrictEqual(sorted(yield* listed(ctx, { subject: "acme:" })), everyone)
        assert.deepStrictEqual(yield* listed(ctx, { subject: "other:" }), [])
        assert.deepStrictEqual(
          sorted(yield* listed(ctx, { target: { kind: WORKSPACE_KIND, id: ctx.workspace } })),
          everyone,
        )
        assert.deepStrictEqual(sorted(yield* listed(ctx, { workspace: ctx.workspace })), everyone)
        assert.deepStrictEqual(yield* listed(ctx, { workspace: "elsewhere" }), [])
        // What waits for me: what failed and what waits on me; never a step, its parent speaks.
        assert.deepStrictEqual(
          sorted(yield* listed(ctx, { waitingForMe: true })),
          sorted([fails, waits]),
        )

        // Dismissed, the failed run no longer waits for me; one that succeeded cannot be.
        yield* client.DismissRun({ id: fails })
        assert.deepStrictEqual(
          yield* listed(ctx, { waitingForMe: true }, (ids) => ids.length === 1),
          [waits],
        )
        const notDismissed = yield* Effect.flip(client.DismissRun({ id: ok }))
        assert.strictEqual(keyOf(notDismissed), "core.run.notDismissable")

        // What ran on the workspace, and its log.
        const here = yield* client.ListRanHere({
          target: { kind: WORKSPACE_KIND, id: ctx.workspace },
        })
        assert.deepStrictEqual(sorted(here.runs.map((one) => one.id)), everyone)
        const chunk = yield* first(client.WatchRunLog({ id: ok, from: 0 }))
        assert.deepStrictEqual(chunk, { offset: 0, text: "all good\n" })
        const later = yield* first(client.WatchRunLog({ id: ok, from: 4 }))
        assert.deepStrictEqual(later, { offset: 4, text: "good\n" })

        // A run that ended cannot be stopped; a run that is not there is said so.
        const ended = yield* Effect.flip(client.StopRun({ id: ok }))
        assert.strictEqual(keyOf(ended), "core.run.ended")
        const unknown = yield* Effect.flip(first(client.WatchRun({ id: "run-gone" })))
        assert.strictEqual(keyOf(unknown), "core.run.unknown")
        const noLog = yield* Effect.flip(first(client.WatchRunLog({ id: "run-gone", from: 0 })))
        assert.strictEqual(keyOf(noLog), "core.run.unknown")
      }),
    ),
  )
})

describe("the waits of a run", () => {
  it.live("a kind's wait for me or not, told once; taken away, the run goes on", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const [told0, told1, go0, go1, go2] = yield* Effect.all([
          Deferred.make<void>(),
          Deferred.make<void>(),
          Deferred.make<void>(),
          Deferred.make<void>(),
          Deferred.make<void>(),
        ])
        yield* registerAcme({
          steps: (scope) =>
            Effect.gen(function* () {
              yield* scope.wait({ id: "delay", reason: literal("A delay"), forMe: false, until: 9 })
              yield* Deferred.succeed(told0, undefined)
              yield* Deferred.await(go0)
              yield* scope.wait({ id: "form", reason: literal("A form"), forMe: true })
              yield* Deferred.succeed(told1, undefined)
              yield* Deferred.await(go1)
              yield* scope.unwait("form")
              yield* scope.unwait("delay")
              yield* Deferred.await(go2)
            }),
        })
        const id = yield* launch(ctx, "steps")

        // A wait that asks nothing of me: waiting, not for me, and no notice.
        yield* Deferred.await(told0)
        const delay = yield* runWhen(ctx, id, statusIs("waiting"))
        assert.deepStrictEqual(
          [delay.waitingForMe, delay.waits.map((wait) => [wait._tag, wait.id])],
          [false, [["Kind", "delay"]]],
        )
        const [held] = delay.waits
        assert.deepStrictEqual(held?._tag === "Kind" ? [held.forMe, held.until] : null, [false, 9])
        assert.deepStrictEqual(yield* noticesOf(ctx, id), [])

        // A wait for me: waiting for me, said once.
        yield* Deferred.succeed(go0, undefined)
        yield* Deferred.await(told1)
        const form = yield* runWhen(ctx, id, (it) => it.waitingForMe)
        assert.deepStrictEqual(
          form.waits.map((wait) => wait.id),
          ["delay", "form"],
        )
        const told = yield* eventually(noticesOf(ctx, id), (it) => it.length > 0)
        assert.deepStrictEqual(
          told.map((one) => [one.kind, one.level, one.href]),
          [["run.waiting", "attention", `/runs/${id}`]],
        )

        // Both taken away: running again, the notice read, then done.
        yield* Deferred.succeed(go1, undefined)
        const back = yield* runWhen(ctx, id, (it) => it.waits.length === 0)
        assert.deepStrictEqual([back.status, back.waitingForMe], ["running", false])
        const read = yield* eventually(noticesOf(ctx, id), (it) =>
          it.every((one) => one.readAt !== null),
        )
        assert.isTrue(read.every((one) => one.readAt !== null))
        yield* Deferred.succeed(go2, undefined)
        assert.deepStrictEqual((yield* runWhen(ctx, id, statusIs("succeeded"))).waits, [])
      }),
    ),
  )

  it.live("a write of the kind's own waits for my yes; my no is the kind's to read", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        yield* registerAcme({
          post: (scope) =>
            Effect.gen(function* () {
              const said = yield* scope.confirm({ preview: PREVIEW, allow: literal("Post") })
              yield* scope.output("summary", said)
            }),
        })
        const asking = (id: string) =>
          runWhen(ctx, id, (it) => it.waits.some((wait) => wait._tag === "Confirm"))

        const denied = yield* launch(ctx, "post")
        const waiting = yield* asking(denied)
        const [confirm] = waiting.waits
        if (confirm?._tag !== "Confirm") return yield* Effect.die("no confirmation")
        // What I am asked shows what would leave, with the kind's own words.
        assert.deepStrictEqual(
          [waiting.status, waiting.waitingForMe, confirm.preview, confirm.allow, confirm.deny],
          ["waiting", true, PREVIEW, literal("Post"), null],
        )
        const wrong = yield* Effect.flip(
          client.AnswerWait({
            run: denied,
            wait: "confirm:other",
            answer: { _tag: "Confirm", allow: true },
          }),
        )
        assert.strictEqual(keyOf(wrong), "core.run.noSuchWait")
        yield* client.AnswerWait({
          run: denied,
          wait: confirm.id,
          answer: { _tag: "Confirm", allow: false },
        })
        const no = yield* runWhen(ctx, denied, statusIs("succeeded"))
        assert.deepStrictEqual([no.outputs, no.waits], [{ summary: "deny" }, []])
        // Answered once: the same answer again is refused.
        const twice = yield* Effect.flip(
          client.AnswerWait({
            run: denied,
            wait: confirm.id,
            answer: { _tag: "Confirm", allow: true },
          }),
        )
        assert.strictEqual(keyOf(twice), "core.run.noSuchWait")

        const allowed = yield* launch(ctx, "post")
        const again = (yield* asking(allowed)).waits.find((wait) => wait._tag === "Confirm")
        yield* client.AnswerWait({
          run: allowed,
          wait: again?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        const yes = yield* runWhen(ctx, allowed, statusIs("succeeded"))
        assert.deepStrictEqual(yes.outputs, { summary: "allow" })
      }),
    ),
  )

  it.live("waits for my reply in its session, and for my answer to what its session asks", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const opened = yield* Deferred.make<string>()
        const go = yield* Deferred.make<void>()
        yield* registerAcme({
          talks: (scope) =>
            Effect.gen(function* () {
              const session = yield* Effect.orDie(scope.openSession({ permissionMode: "default" }))
              yield* scope.waitForReply(session.id, literal("Tell me which file"))
              yield* Deferred.succeed(opened, session.id)
              yield* Deferred.await(go)
            }),
        })
        const id = yield* launch(ctx, "talks")
        const session = yield* Deferred.await(opened)

        // My reply is what it waits for.
        const reply = yield* runWhen(ctx, id, (it) => it.waits.some((w) => w._tag === "Reply"))
        assert.deepStrictEqual(
          [reply.status, reply.waitingForMe, reply.waits.map((wait) => wait._tag)],
          ["waiting", true, ["Reply"]],
        )
        // Written to the session, the reply is there: what the session asks next is a wait too.
        yield* client.SendToSession({ id: session, text: "ask ls" })
        const asked = yield* runWhen(
          ctx,
          id,
          (it) => it.waits.length === 1 && it.waits[0]?._tag === "Session",
        )
        const [request] = asked.waits
        if (request?._tag !== "Session") return yield* Effect.die("no request")
        assert.deepStrictEqual(
          [asked.status, asked.waitingForMe, request.session],
          ["waiting", true, session],
        )
        const pending = (yield* sessionOf(session)).pending.map((one) => one.id)
        assert.deepStrictEqual(pending, [request.request])

        // Answered in the session: the run no longer waits.
        yield* client.AnswerPermission({
          id: session,
          requestId: request.request,
          decision: new Allow(),
        })
        const back = yield* runWhen(ctx, id, (it) => it.waits.length === 0)
        assert.deepStrictEqual([back.status, back.waitingForMe], ["running", false])
        yield* Deferred.succeed(go, undefined)
        yield* runWhen(ctx, id, statusIs("succeeded"))
      }),
    ),
  )

  it.live("waits, without asking me, while its session waits for Claude's usage limit", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const opened = yield* Deferred.make<string>()
        const go = yield* Deferred.make<void>()
        const scripted = yield* Scripted
        scripted.turnFault = "quota"
        yield* registerAcme({
          talks: (scope) =>
            Effect.gen(function* () {
              const session = yield* Effect.orDie(scope.openSession({ permissionMode: "default" }))
              yield* Effect.orDie(session.send("hello"))
              yield* Deferred.succeed(opened, session.id)
              yield* Deferred.await(go)
            }),
        })
        const id = yield* launch(ctx, "talks")
        const session = yield* Deferred.await(opened)

        // Paused: the run waits on the limit, until its reset, and asks nothing of me.
        const limited = yield* runWhen(ctx, id, (it) => it.waits.some((w) => w._tag === "Limit"))
        const paused = yield* sessionOf(session)
        assert.deepStrictEqual(
          [limited.status, limited.waitingForMe, limited.waits],
          [
            "waiting",
            false,
            [
              {
                _tag: "Limit",
                id: `limit:${session}`,
                since: paused.pause?.since ?? 0,
                session,
                until: paused.pause?.until ?? 0,
              },
            ],
          ],
        )

        // The limit gone, "Try now" sends the turn: the run goes on.
        scripted.turnFault = null
        yield* client.RetryPausedTurn({ id: session })
        const back = yield* runWhen(ctx, id, (it) => it.waits.length === 0)
        assert.deepStrictEqual([back.status, back.waitingForMe], ["running", false])
        yield* Deferred.succeed(go, undefined)
        yield* runWhen(ctx, id, statusIs("succeeded"))
      }),
    ),
  )
})

/** Bodies by name: one that runs, one that waits for me, one that fails, one cut, one that ends. */
const W_BODIES: Readonly<Record<string, Body>> = {
  runs: () => Effect.never,
  waits: (scope) =>
    Effect.andThen(
      scope.wait({ id: "form", reason: literal("A form"), forMe: true }),
      Effect.never,
    ),
  fails: () => Effect.fail(new RunFailed({ message: literal("It failed.") })),
  cut: () => Effect.fail(new RunInterrupted({ message: literal("It was cut.") })),
  child: () => Effect.void,
}

describe("pause, resume, stop and abandon", () => {
  it.live("a pause interrupts the run, tells nothing, waits for nothing, and resumes", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const resumed = yield* Deferred.make<string>()
        yield* registerAcme(W_BODIES, {
          resume: (scope) => Deferred.succeed(resumed, scope.run.id),
        })
        const id = yield* launch(ctx, "waits")
        yield* runWhen(ctx, id, (it) => it.waitingForMe)
        yield* client.PauseRun({ id })
        const paused = yield* runWhen(ctx, id, statusIs("interrupted"))
        assert.deepStrictEqual(
          [paused.paused, paused.waitingForMe, paused.waits, keyOf(paused.error)],
          [true, false, [], "core.run.paused"],
        )
        // My own pause is not news.
        yield* Effect.sleep("200 millis")
        assert.notInclude(
          (yield* noticesOf(ctx, id)).map((one) => one.kind),
          "run.interrupted",
        )
        const again = yield* Effect.flip(client.PauseRun({ id }))
        assert.strictEqual(keyOf(again), "core.run.notPausable")

        const summary = yield* client.ResumeRun({ id })
        assert.strictEqual(summary.status, "running")
        assert.strictEqual(yield* Deferred.await(resumed), id)
        const done = yield* runWhen(ctx, id, statusIs("succeeded"))
        assert.deepStrictEqual([done.paused, done.error], [false, null])
      }),
    ),
  )

  it.live("a kind without a way to resume refuses Resume, with why", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        yield* registerAcme(W_BODIES)
        const id = yield* launch(ctx, "runs")
        yield* runWhen(ctx, id, statusIs("running"))
        yield* client.PauseRun({ id })
        yield* runWhen(ctx, id, statusIs("interrupted"))
        const refused = yield* Effect.flip(client.ResumeRun({ id }))
        assert.strictEqual(keyOf(refused), "core.run.notResumable")
        // Stopped instead: cancelled, out of what waits for me.
        yield* client.StopRun({ id })
        const stopped = yield* runWhen(ctx, id, statusIs("cancelled"))
        assert.deepStrictEqual(
          [stopped.waitingForMe, stopped.paused, keyOf(stopped.error)],
          [false, false, "core.run.stopped"],
        )
      }),
    ),
  )

  it.live("after Stop and after Pause, no task of its sessions lives", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const opened = yield* Queue.unbounded<string>()
        yield* registerAcme(
          {
            works: (scope) =>
              Effect.gen(function* () {
                const session = yield* Effect.orDie(
                  scope.openSession({ permissionMode: "default" }),
                )
                yield* Queue.offer(opened, session.id)
                yield* Effect.never
              }),
          },
          { resume: () => Effect.never },
        )
        /** A run whose session works under way, an agent and a monitor in its background. */
        const busy = Effect.gen(function* () {
          const id = yield* launch(ctx, "works")
          const session = yield* Queue.take(opened)
          yield* client.SendToSession({ id: session, text: "/conversation work-under-way" })
          yield* tasksWhen(
            client.WatchSessionTasks({ id: session }),
            (held) =>
              [...held.tasks.values()].filter((task) => task.state === "working").length >= 3,
          ).pipe(Effect.timeout("15 seconds"))
          return { id, session }
        })
        /** What still lives in `session`, once it no longer works. */
        const leftIn = (session: string) =>
          Effect.gen(function* () {
            const held = yield* tasksWhen(
              client.WatchSessionTasks({ id: session }),
              (all) =>
                all.tasks.size > 0 &&
                [...all.tasks.values()].every((task) => task.state !== "working"),
            ).pipe(Effect.timeout("15 seconds"))
            const after = yield* sessionOf(session)
            return {
              causes: [...new Set([...held.tasks.values()].map((task) => task.cause))],
              background: after.background,
              live: after.live,
            }
          })

        const stopped = yield* busy
        yield* client.StopRun({ id: stopped.id })
        yield* runWhen(ctx, stopped.id, statusIs("cancelled"))
        const afterStop = yield* leftIn(stopped.session)
        assert.deepStrictEqual(afterStop.background, 0)
        assert.isFalse(afterStop.live)
        assert.include(afterStop.causes, "me")

        const paused = yield* busy
        yield* client.PauseRun({ id: paused.id })
        yield* runWhen(ctx, paused.id, statusIs("interrupted"))
        const afterPause = yield* leftIn(paused.session)
        assert.deepStrictEqual(afterPause.background, 0)
        assert.isFalse(afterPause.live)
        assert.include(afterPause.causes, "me")
      }),
    ),
  )

  it.live(
    "an abandon stops the body, runs the kind's cancel with its steps and waits, then ends cancelled",
    () =>
      withApp((ctx) =>
        Effect.gen(function* () {
          const { client } = ctx
          const child = yield* Deferred.make<Run>()
          const go = yield* Deferred.make<void>()
          yield* registerAcme(W_BODIES, {
            cancel: (scope) =>
              Effect.gen(function* () {
                const launched = yield* Effect.orDie(
                  scope.children.launch({
                    subject: acme("child"),
                    targets: [],
                    inputs: {},
                    place: "parent",
                    step: "cancel#1",
                  }),
                )
                yield* Stream.runDrain(scope.children.follow(launched.id))
                yield* Deferred.succeed(child, launched)
                yield* scope.wait({ id: "clean", reason: literal("Clean?"), forMe: true })
                yield* Deferred.await(go)
                yield* scope.unwait("clean")
              }),
          })
          const id = yield* launch(ctx, "runs")
          yield* runWhen(ctx, id, statusIs("running"))
          yield* client.AbandonRun({ id })

          const launched = yield* Deferred.await(child)
          assert.deepStrictEqual(launched.launchedBy, { _tag: "Run", run: id, step: "cancel#1" })
          yield* runWhen(ctx, launched.id, statusIs("succeeded"))
          const asking = yield* runWhen(ctx, id, (it) => it.waitingForMe)
          assert.deepStrictEqual(
            [asking.status, asking.abandoning, asking.waits.map((wait) => wait.id)],
            ["waiting", true, ["clean"]],
          )
          // Abandoning, it cannot be paused.
          assert.strictEqual(
            keyOf(yield* Effect.flip(client.PauseRun({ id }))),
            "core.run.notPausable",
          )
          yield* Deferred.succeed(go, undefined)
          const done = yield* runWhen(ctx, id, statusIs("cancelled"))
          assert.deepStrictEqual(
            [done.abandoning, done.waitingForMe, keyOf(done.error)],
            [false, false, "core.run.abandoned"],
          )
        }),
      ),
  )

  it.live("an abandon is taken from waiting, failed and interrupted, refused once ended", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const cancelled: Array<string> = []
        yield* registerAcme(W_BODIES, {
          cancel: (scope) => Effect.sync(() => void cancelled.push(named(scope))),
        })
        const waits = yield* launch(ctx, "waits")
        yield* runWhen(ctx, waits, statusIs("waiting"))
        const fails = yield* launch(ctx, "fails")
        yield* runWhen(ctx, fails, statusIs("failed"))
        const cut = yield* launch(ctx, "cut")
        const interrupted = yield* runWhen(ctx, cut, statusIs("interrupted"))
        assert.deepStrictEqual(
          [interrupted.error, interrupted.waitingForMe],
          [literal("It was cut."), true],
        )
        for (const id of [waits, fails, cut]) {
          yield* client.AbandonRun({ id })
          const done = yield* runWhen(ctx, id, statusIs("cancelled"))
          assert.deepStrictEqual(
            [done.abandoning, done.waits, done.waitingForMe, keyOf(done.error)],
            [false, [], false, "core.run.abandoned"],
          )
        }
        assert.deepStrictEqual(cancelled, ["waits", "fails", "cut"])
        const ended = yield* Effect.flip(client.AbandonRun({ id: waits }))
        assert.strictEqual(keyOf(ended), "core.run.notAbandonable")
        const child = yield* launch(ctx, "child")
        yield* runWhen(ctx, child, statusIs("succeeded"))
        const succeeded = yield* Effect.flip(client.AbandonRun({ id: child }))
        assert.strictEqual(keyOf(succeeded), "core.run.notAbandonable")
      }),
    ),
  )

  it.live("Stop of a kind with a cancel abandons; a second Stop or Abandon ends it at once", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const entered = yield* Deferred.make<void>()
        yield* registerAcme(W_BODIES, {
          cancel: () => Effect.andThen(Deferred.succeed(entered, undefined), Effect.never),
        })
        const stopped = yield* launch(ctx, "runs")
        yield* runWhen(ctx, stopped, statusIs("running"))
        yield* client.StopRun({ id: stopped })
        yield* Deferred.await(entered)
        const abandoning = yield* runWhen(ctx, stopped, (it) => it.abandoning)
        assert.strictEqual(abandoning.status, "running")
        yield* client.StopRun({ id: stopped })
        const now = yield* runWhen(ctx, stopped, statusIs("cancelled"))
        assert.deepStrictEqual([now.abandoning, keyOf(now.error)], [false, "core.run.stopped"])

        const twice = yield* launch(ctx, "runs")
        yield* runWhen(ctx, twice, statusIs("running"))
        yield* client.AbandonRun({ id: twice })
        yield* runWhen(ctx, twice, (it) => it.abandoning)
        yield* client.AbandonRun({ id: twice })
        const ended = yield* runWhen(ctx, twice, statusIs("cancelled"))
        assert.deepStrictEqual([ended.abandoning, keyOf(ended.error)], [false, "core.run.stopped"])
      }),
    ),
  )

  it.live("a kind without a cancel: Abandon ends the run cancelled at once, from failed too", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        yield* registerAcme(W_BODIES)
        const runs = yield* launch(ctx, "runs")
        yield* runWhen(ctx, runs, statusIs("running"))
        const fails = yield* launch(ctx, "fails")
        yield* runWhen(ctx, fails, statusIs("failed"))
        for (const id of [runs, fails]) {
          yield* client.AbandonRun({ id })
          const done = yield* runWhen(ctx, id, statusIs("cancelled"))
          assert.deepStrictEqual(
            [done.abandoning, keyOf(done.error)],
            [false, "core.run.abandoned"],
          )
        }
      }),
    ),
  )

  it.live("a cancel that fails still ends the run cancelled, its error shown", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* registerAcme(W_BODIES, {
          cancel: () => Effect.fail(new RunFailed({ message: literal("Cleanup failed.") })),
        })
        const id = yield* launch(ctx, "runs")
        yield* runWhen(ctx, id, statusIs("running"))
        yield* ctx.client.AbandonRun({ id })
        const done = yield* runWhen(ctx, id, statusIs("cancelled"))
        assert.deepStrictEqual([done.abandoning, done.error], [false, literal("Cleanup failed.")])
      }),
    ),
  )
})

/** The step number of a run of a chain: `0` for the top, `<n>` for a step `<name>#<n>`. */
const depthOf = (scope: RunScope) =>
  scope.run.launchedBy._tag === "Run" ? Number(scope.run.launchedBy.step.split("#")[1]) : 0

/** A session a run of a chain opened, as it opened: before its tree ends and closes it. */
interface Opened {
  readonly run: string
  readonly session: string
  readonly mode: PermissionMode
  /** Who is behind it, as its own grant says. */
  readonly behind: Behind
}

/**
 * A body that opens one session asking for the mode that does the most without me (told to
 * `opened`), then launches the next step of its chain, as deep as `deepest`, in its folder, and
 * follows it. A launch refused is told to `refused` when given (the body then ends), else dies.
 */
const chain =
  (
    deepest: number,
    opened: Array<Opened>,
    held: HeldSessions["Service"],
    refused?: Array<Text>,
  ): Body =>
  (scope) =>
    Effect.gen(function* () {
      const depth = depthOf(scope)
      const own = yield* Effect.orDie(scope.openSession({ permissionMode: "auto" }))
      const session = yield* Effect.orDie(held.get(own.id))
      opened.push({
        run: scope.run.id,
        session: session.id,
        mode: session.permissionMode,
        behind: session.grant.behind,
      })
      if (depth >= deepest) return
      const launched = yield* Effect.result(
        scope.children.launch({
          subject: scope.run.subject,
          targets: [],
          inputs: {},
          place: "parent",
          step: `${named(scope)}#${depth + 1}`,
        }),
      )
      if (launched._tag === "Failure") {
        if (refused === undefined) return yield* Effect.die(launched.failure)
        refused.push(launched.failure.message)
        return
      }
      yield* Stream.runDrain(scope.children.follow(launched.success.id))
    })

/**
 * The runs of the chain under `top`, `steps` deep (`top` first, each step after its parent), once
 * all ended, the last with no step of its own. Each wait is for one step's work: down the chain as
 * each step is launched, then each run's end from the deepest up. The top's end alone would wait
 * for the whole chain, every launch of a step included, at once.
 */
const treeOf = (ctx: Ctx, top: string, steps: number) =>
  Effect.gen(function* () {
    const ids = [top]
    let last = top
    for (let depth = 0; depth < steps; depth++) {
      const [next] = yield* listed(ctx, { parent: last }, (found) => found.length > 0)
      assert.isDefined(next)
      ids.push(next)
      last = next
    }
    const tree: Array<Run> = []
    for (const id of ids.toReversed()) {
      tree.unshift(yield* runWhen(ctx, id, statusIs("succeeded", "failed", "cancelled")))
    }
    assert.deepStrictEqual(yield* listed(ctx, { parent: last }), [])
    return tree
  })

/** What the sessions of `runs` were opened with, in the order of `runs`. */
const openedBy = (opened: ReadonlyArray<Opened>, runs: ReadonlyArray<Run>) =>
  runs.map((run) => opened.find((one) => one.run === run.id))

const ruleOn = (subject: Subject): Rule => ({
  id: "r-1",
  name: "On the workspace",
  enabled: true,
  on: ["core.run.failed"],
  where: {},
  subject,
  inputs: {},
  owner: "core",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: { at: 0, saw: null },
})

describe("child runs, the steps of a run", () => {
  it.live("a body launches a step in its folder, follows it to its end and reads its log", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const launched = yield* Deferred.make<Run>()
        const followed = yield* Deferred.make<ReadonlyArray<Run>>()
        const tail = yield* Deferred.make<string>()
        yield* registerAcme({
          child: (scope) => Effect.andThen(scope.log("child says hi"), scope.limitReached("cost")),
          parent: (scope) =>
            Effect.gen(function* () {
              const child = yield* Effect.orDie(
                scope.children.launch({
                  subject: acme("child"),
                  targets: [],
                  inputs: { note: { value: "Written by someone", trust: "outside" } },
                  place: "parent",
                  step: "child#1",
                }),
              )
              yield* Deferred.succeed(launched, child)
              yield* Deferred.succeed(
                followed,
                yield* Stream.runCollect(scope.children.follow(child.id)),
              )
              yield* Deferred.succeed(tail, yield* scope.children.log(child.id, 6))
              // A run that is not its step is neither followed nor read.
              assert.deepStrictEqual(
                yield* Stream.runCollect(scope.children.follow(scope.run.id)),
                [],
              )
              assert.strictEqual(yield* scope.children.log(scope.run.id, 6), "")
            }),
        })
        const parent = yield* launch(ctx, "parent")

        const child = yield* Deferred.await(launched)
        assert.deepStrictEqual(
          [child.launchedBy, child.parent, child.grant.behind],
          [{ _tag: "Run", run: parent, step: "child#1" }, parent, "me"],
        )
        assert.deepStrictEqual(
          child.inputs.map(({ name, value, trust }) => [name, value, trust]),
          [["note", "Written by someone", "outside"]],
        )
        const seen = yield* Deferred.await(followed)
        const last = seen.at(-1)
        assert.deepStrictEqual(
          [last?.status, last?.placement.path, last?.readOutside, last?.limit],
          ["succeeded", ctx.folder, true, "cost"],
        )
        assert.isTrue(seen.every((it) => it.id === child.id))
        assert.strictEqual(yield* Deferred.await(tail), "ys hi\n")
        const done = yield* runWhen(ctx, parent, statusIs("succeeded"))
        // Its step's mark never reaches the parent by itself.
        assert.isFalse(done.readOutside)
        assert.deepStrictEqual(yield* listed(ctx, { parent }), [child.id])
        // A step is never told about on its own: its parent is the one line.
        assert.deepStrictEqual(yield* noticesOf(ctx, child.id), [])
        const told = yield* eventually(noticesOf(ctx, parent), (it) => it.length > 0)
        assert.deepStrictEqual(
          told.map((one) => one.kind),
          ["run.succeeded"],
        )
      }),
    ),
  )

  it.live("a step's wait for me goes up its parents, two deep, the top the one line", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const opened = yield* Deferred.make<string>()
        yield* registerAcme({
          top: (scope) =>
            Effect.gen(function* () {
              const mid = yield* Effect.orDie(
                scope.children.launch({
                  subject: acme("mid"),
                  targets: [],
                  inputs: {},
                  place: "own",
                  step: "mid#1",
                }),
              )
              yield* Stream.runDrain(scope.children.follow(mid.id))
            }),
          mid: (scope) =>
            Effect.gen(function* () {
              const leaf = yield* Effect.orDie(
                scope.children.launch({
                  subject: acme("leaf"),
                  targets: [],
                  inputs: {},
                  place: "parent",
                  step: "leaf#1",
                  sessions: { tools: [], instructions: "Be brief." },
                }),
              )
              yield* Stream.runDrain(scope.children.follow(leaf.id))
            }),
          leaf: (scope) =>
            Effect.gen(function* () {
              const session = yield* Effect.orDie(scope.openSession({ permissionMode: "auto" }))
              yield* Deferred.succeed(opened, session.id)
              yield* scope.wait({ id: "form", reason: literal("A form"), forMe: true })
              return yield* Effect.never
            }),
        })
        const top = yield* launch(ctx, "top")
        const session = yield* Deferred.await(opened)
        const [mid] = yield* listed(ctx, { parent: top }, (ids) => ids.length === 1)
        const [leaf] = yield* listed(ctx, { parent: mid ?? "" }, (ids) => ids.length === 1)
        if (mid === undefined || leaf === undefined) return yield* Effect.die("no steps")

        // The leaf waits for me: its parent carries it, and the top carries its parent.
        const waiting = yield* runWhen(ctx, top, (it) => it.waitingForMe)
        const [wait] = waiting.waits
        assert.deepStrictEqual(
          [
            waiting.status,
            wait?._tag,
            wait?._tag === "Child" ? wait.run : null,
            keyOf(wait?._tag === "Child" ? wait.reason : null),
          ],
          ["waiting", "Child", mid, "core.run.childWaits"],
        )
        const middle = yield* runWhen(ctx, mid, (it) => it.waits.length > 0)
        assert.deepStrictEqual(
          [
            middle.status,
            middle.waitingForMe,
            middle.waits.map((one) => one._tag === "Child" && one.run),
          ],
          ["waiting", false, [leaf]],
        )
        const below = yield* runWhen(ctx, leaf, statusIs("waiting"))
        assert.isFalse(below.waitingForMe)
        // One line for me: the top's.
        yield* eventually(noticesOf(ctx, top), (it) => it.length > 0)
        assert.deepStrictEqual(yield* noticesOf(ctx, mid), [])
        assert.deepStrictEqual(yield* noticesOf(ctx, leaf), [])

        // Its session is the leaf's, in the top's place, mine, with what its parent gave it.
        const opening = yield* sessionOf(session)
        assert.deepStrictEqual(
          [opening.run, opening.permissionMode, opening.cwd],
          [leaf, "auto", below.placement.path],
        )
        assert.deepStrictEqual(below.fromParent, { tools: [], instructions: "Be brief." })

        // What happened in the leaf, its session's included, is of the top's tree.
        const events = yield* Events
        const view = yield* eventually(events.view({ root: top }), (it) =>
          it.events.some((one) => one.name === "core.session.started"),
        )
        const of = (name: string, run: string) =>
          view.events.find((one) => one.name === name && one.scope?.run === run)
        assert.deepStrictEqual(of("core.run.childLaunched", mid)?.data.run, leaf)
        assert.deepStrictEqual(of("core.run.queued", leaf)?.scope, { run: leaf, root: top })
        assert.deepStrictEqual(of("core.session.started", leaf)?.scope, {
          run: leaf,
          root: top,
          session,
        })
      }),
    ),
  )

  it.live("stopping a parent stops its body, then its live steps, each cancelled", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const launched = yield* Deferred.make<string>()
        yield* registerAcme({
          child: () => Effect.never,
          parent: (scope) =>
            Effect.gen(function* () {
              const child = yield* Effect.orDie(
                scope.children.launch({
                  subject: acme("child"),
                  targets: [],
                  inputs: {},
                  place: "parent",
                  step: "child#1",
                }),
              )
              yield* Deferred.succeed(launched, child.id)
              return yield* Effect.never
            }),
        })
        const parent = yield* launch(ctx, "parent")
        const child = yield* Deferred.await(launched)
        yield* runWhen(ctx, child, statusIs("running"))
        yield* ctx.client.StopRun({ id: parent })
        const stopped = yield* runWhen(ctx, child, statusIs("cancelled"))
        assert.strictEqual(keyOf(stopped.error), "core.run.stopped")
        const done = yield* runWhen(ctx, parent, statusIs("cancelled", "succeeded", "failed"))
        assert.deepStrictEqual([done.status, keyOf(done.error)], ["cancelled", "core.run.stopped"])
      }),
    ),
  )

  // A body that follows its step (`children.follow`) would see it end and return, ending the
  // parent `succeeded`: Stop interrupts the body before it stops the steps.
  it.live("stopping a parent that follows its step ends it cancelled, not succeeded", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const launched = yield* Deferred.make<string>()
        yield* registerAcme({
          child: () => Effect.never,
          parent: (scope) =>
            Effect.gen(function* () {
              const child = yield* Effect.orDie(
                scope.children.launch({
                  subject: acme("child"),
                  targets: [],
                  inputs: {},
                  place: "parent",
                  step: "child#1",
                }),
              )
              yield* Deferred.succeed(launched, child.id)
              yield* Stream.runDrain(scope.children.follow(child.id))
            }),
        })
        const parent = yield* launch(ctx, "parent")
        const child = yield* Deferred.await(launched)
        yield* runWhen(ctx, child, statusIs("running"))
        yield* ctx.client.StopRun({ id: parent })
        yield* runWhen(ctx, child, statusIs("cancelled"))
        const done = yield* runWhen(ctx, parent, statusIs("cancelled", "succeeded", "failed"))
        assert.deepStrictEqual([done.status, keyOf(done.error)], ["cancelled", "core.run.stopped"])
      }),
    ),
  )

  it.live(
    "a tree goes 16 launches deep at most: the 17th is refused, my mode kept down to it",
    () =>
      withApp((ctx) =>
        Effect.gen(function* () {
          const opened: Array<Opened> = []
          const refused: Array<Text> = []
          yield* registerAcme({ nest: chain(18, opened, yield* HeldSessions, refused) })
          const tree = yield* treeOf(ctx, yield* launch(ctx, "nest"), 16)
          assert.lengthOf(tree, 17)
          assert.isTrue(tree.every((run) => run.status === "succeeded"))
          const [top, ...steps] = tree
          assert.deepStrictEqual(top?.launchedBy, { _tag: "Me" })
          assert.deepStrictEqual(
            steps.map((run) => (run.launchedBy._tag === "Run" ? run.launchedBy.step : null)),
            steps.map((_, i) => `nest#${i + 1}`),
          )
          // Each step one launch less deep than its parent, its grant kept in its file.
          assert.deepStrictEqual(
            tree.map((run) => [run.grant.behind, run.grant.depth, run.grant.gesture]),
            tree.map((_, i) => ["me", 16 - i, i === 0]),
          )
          // The 17th launch in a row is refused, with why; every session of the tree is mine.
          assert.deepStrictEqual(refused.map(keyOf), ["core.run.limit.depth"])
          const modes = openedBy(opened, tree).map((one) => [one?.mode, one?.behind])
          assert.deepStrictEqual(modes, Array(17).fill(["auto", "me"]))
        }),
      ),
  )
})

describe("the mode of a rule's run launched alone", () => {
  it.live("caps the sessions of its steps, as deep as they go, unless I released it", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const opened: Array<Opened> = []
        yield* registerAcme({ lead: chain(2, opened, yield* HeldSessions) })
        const launcher = yield* Launcher
        const firing = {
          event: "ev-1",
          depth: 1,
          target: { kind: WORKSPACE_KIND, id: ctx.workspace },
        }
        const modesOf = (runs: ReadonlyArray<Run>) => openedBy(opened, runs).map((one) => one?.mode)

        // Alone: every session of the tree in my default mode, whatever its kind asks for.
        const alone = yield* launcher.launchByRule(yield* keptAlone(ruleOn(acme("lead"))), firing)
        const capped = yield* treeOf(ctx, alone.id, 2)
        assert.deepStrictEqual(modesOf(capped), ["default", "default", "default"])
        // The rule behind each of them, down the tree; its writes ask me.
        assert.isTrue(
          capped.every((run) => run.grant.behind === "rule" && run.status === "succeeded"),
        )
        // Once the tree is over, its steps' sessions are closed; the top's stays.
        const sessions = yield* HeldSessions
        const held = yield* eventually(sessions.list, (all) =>
          capped.slice(1).every((run) => !all.some((one) => one.run === run.id)),
        )
        assert.deepStrictEqual(
          capped.map((run) => held.some((one) => one.run === run.id)),
          [true, false, false],
        )

        // Released by me: the kind's own mode, steps included.
        const released = yield* launcher.launchByRule(ruleOn(acme("lead")), {
          ...firing,
          event: "ev-2",
          released: true,
        })
        assert.deepStrictEqual(modesOf(yield* treeOf(ctx, released.id, 2)), [
          "auto",
          "auto",
          "auto",
        ])

        // A launch of mine is not capped either.
        const mine = yield* treeOf(ctx, yield* launch(ctx, "lead"), 2)
        assert.deepStrictEqual(modesOf(mine), ["auto", "auto", "auto"])
      }),
    ),
  )

  it.live("caps a plugin's trigger's run too, and a session its body opens through Sessions", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        // The `Sessions` facet a plugin's layer receives.
        const factory = Option.getOrThrow(yield* Effect.serviceOption(PluginEnvFactory))
        const env = yield* factory.make(
          {
            manifest: new PluginManifest({ id: "probe", name: "Probe", description: "" }),
            directory: "/nowhere",
            entries: {},
            options: {},
          },
          yield* Effect.scope,
          { settings: [], notices: [], events: [], store: null, tools: [] },
        )
        const facet = Context.get(env, Sessions)
        const held = yield* HeldSessions
        const opened: Array<Opened> = []
        const byFacet: Array<Session> = []
        yield* registerAcme({
          lead: chain(1, opened, held),
          // Around `openSession`: the body opens its session itself, asking for the most.
          own: (scope) =>
            Effect.gen(function* () {
              const own = yield* Effect.orDie(
                facet.create({ cwd: scope.cwd, permissionMode: "auto" }),
              )
              byFacet.push(yield* Effect.orDie(held.get(own.id)))
            }),
        })
        const launcher = yield* Launcher
        const alone = (name: string) =>
          launcher.launchByTrigger("probe", {
            trigger: "nightly",
            subject: acme(name),
            targets: [{ kind: WORKSPACE_KIND, id: ctx.workspace }],
          })

        // Nobody behind a trigger's run nor its step: my default mode, nobody behind its sessions.
        const tree = yield* treeOf(ctx, (yield* alone("lead")).id, 1)
        assert.deepStrictEqual(
          openedBy(opened, tree).map((one) => [one?.mode, one?.behind]),
          [
            ["default", "nobody"],
            ["default", "nobody"],
          ],
        )

        // A session its body opens through `Sessions` gets the same bounds.
        yield* runWhen(ctx, (yield* alone("own")).id, statusIs("succeeded"))
        assert.deepStrictEqual(
          [byFacet[0]?.permissionMode, byFacet[0]?.grant.behind, byFacet[0]?.origin?.plugin],
          ["default", "nobody", "probe"],
        )
        // From a run of mine, the mode it asks for, and I am behind it.
        yield* runWhen(ctx, yield* launch(ctx, "own"), statusIs("succeeded"))
        assert.deepStrictEqual(
          [byFacet[1]?.permissionMode, byFacet[1]?.grant.behind],
          ["auto", "me"],
        )
        // Outside any run, something I set up acts without my gesture: `auto` only when it is my
        // mode, the wider of mine and `acceptEdits` otherwise.
        const outside = yield* Effect.orDie(
          Effect.flatMap(facet.create({ cwd: ctx.folder, permissionMode: "auto" }), (own) =>
            held.get(own.id),
          ),
        )
        assert.deepStrictEqual(
          [outside.permissionMode, outside.grant.behind],
          ["acceptEdits", "rule"],
        )
      }),
    ),
  )
})

const DAY = 24 * 60 * 60 * 1000

describe("what is kept of the runs", () => {
  it.live("deletes, family by family, the runs that ended longer ago than I keep them", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client, home } = ctx
        const forgotten: Array<string> = []
        yield* registerAcme(
          {
            ok: (scope) => scope.log("all good"),
            waits: (scope) =>
              Effect.andThen(
                scope.wait({ id: "form", reason: literal("A form"), forMe: true }),
                Effect.never,
              ),
            parent: (scope) =>
              Effect.gen(function* () {
                const child = yield* Effect.orDie(
                  scope.children.launch({
                    subject: acme("ok"),
                    targets: [],
                    inputs: {},
                    place: "parent",
                    step: "ok#1",
                  }),
                )
                yield* Stream.runDrain(scope.children.follow(child.id))
              }),
          },
          { forget: (id) => Effect.sync(() => void forgotten.push(id)) },
        )
        const old = yield* launch(ctx, "ok")
        yield* runWhen(ctx, old, statusIs("succeeded"))
        const recent = yield* launch(ctx, "ok")
        yield* runWhen(ctx, recent, statusIs("succeeded"))
        const waits = yield* launch(ctx, "waits")
        yield* runWhen(ctx, waits, statusIs("waiting"))
        const parent = yield* launch(ctx, "parent")
        yield* runWhen(ctx, parent, statusIs("succeeded"))
        const [child] = yield* listed(ctx, { parent })
        if (child === undefined) return yield* Effect.die("no child")
        assert.isTrue(existsSync(`${home}/runs/${old}.log`))

        // Time passes: what ended is dated back, a parent long ago, its step lately.
        const store = yield* RunStore
        const now = Date.now()
        const endedAgo = (id: string, days: number) =>
          store.update(id, (run) => ({
            ...run,
            createdAt: now - days * DAY - 1000,
            endedAt: now - days * DAY,
          }))
        yield* endedAgo(old, 40)
        yield* endedAgo(parent, 40)
        yield* endedAgo(child, 2)
        yield* store.update(waits, (run) => ({ ...run, createdAt: now - 40 * DAY }))

        // Kept 30 days: only the old one goes; a family goes whole or not at all.
        assert.deepStrictEqual(yield* (yield* RunRetention).purge, [old])
        assert.deepStrictEqual(
          sorted(yield* listed(ctx, {}, (ids) => !ids.includes(old))),
          sorted([recent, waits, parent, child]),
        )
        assert.strictEqual(
          keyOf(yield* Effect.flip(first(client.WatchRun({ id: old })))),
          "core.run.unknown",
        )
        assert.isFalse(existsSync(`${home}/runs/${old}.json`))
        assert.isFalse(existsSync(`${home}/runs/${old}.log`))
        assert.notInclude(readFileSync(`${home}/runs.json`, "utf8"), old)
        const here = yield* client.ListRanHere({
          target: { kind: WORKSPACE_KIND, id: ctx.workspace },
        })
        assert.notInclude(
          here.runs.map((one) => one.id),
          old,
        )
        // Its kind forgets what it kept of it.
        yield* eventually(
          Effect.sync(() => forgotten),
          (it) => it.length === 1,
        )
        assert.deepStrictEqual(forgotten, [old])

        // Kept a day only, from Settings: the family goes, together; what waits stays.
        const preferences = yield* first(client.WatchPreferences())
        yield* client.SetPreferences({ patch: { runs: { ...preferences.runs, keepDays: 1 } } })
        assert.deepStrictEqual(
          sorted(yield* listed(ctx, {}, (ids) => !ids.includes(parent))),
          sorted([recent, waits]),
        )
        yield* eventually(
          Effect.sync(() => existsSync(`${home}/runs/${child}.json`)),
          (it) => !it,
        )
        assert.isFalse(existsSync(`${home}/runs/${child}.json`))
      }),
    ),
  )
})

/** A secret of the vault: long enough for the redactor, unlike any word. */
const SECRET = "vault-secret-5e1b7c0a93d2"

/** The file of the run `id` once it says the run is `failed`: it is written just after the change. */
const failedOnDisk = (home: string, id: string) =>
  eventually(
    Effect.sync(() => readFileSync(`${home}/runs/${id}.json`, "utf8")),
    (text) => text.includes('"status":"failed"'),
  )

/** Saves `SECRET` in the vault, and waits until the redactor knows it. */
const keepSecret = Effect.gen(function* () {
  yield* (yield* Secrets).set("core", "token", Redacted.make(SECRET))
  const redactor = yield* Redactor
  yield* eventually(redactor.scrub(SECRET), (it) => it !== SECRET)
})

/** Bodies that each put the secret somewhere a run keeps or tells. */
const LEAKY: Readonly<Record<string, Body>> = {
  says: (scope) =>
    Effect.gen(function* () {
      yield* scope.log(`calling with ${SECRET}`)
      yield* scope.output("summary", `answered for ${SECRET}`)
    }),
  refused: () => Effect.fail(new RunFailed({ message: literal(`refused for ${SECRET}`) })),
  dies: () => Effect.die(new Error(`request with ${SECRET} failed`)),
}

describe("a secret of the vault", () => {
  it.live("is never in a run's log, its events nor its notices", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client, home } = ctx
        yield* keepSecret
        yield* registerAcme(LEAKY)
        const says = yield* launch(ctx, "says")
        yield* runWhen(ctx, says, statusIs("succeeded"))
        const refused = yield* launch(ctx, "refused")
        yield* runWhen(ctx, refused, statusIs("failed"))
        const dies = yield* launch(ctx, "dies")
        yield* runWhen(ctx, dies, statusIs("failed"))

        // The log, as the page reads it and as it is kept.
        const chunk = yield* first(client.WatchRunLog({ id: says, from: 0 }))
        assert.strictEqual(chunk.text, "calling with •••\n")
        assert.notInclude(readFileSync(`${home}/runs/${says}.log`, "utf8"), SECRET)

        // The events: an output, a reason.
        const events = yield* Events
        for (const id of [says, refused, dies]) {
          const view = yield* eventually(events.view({ root: id }), (it) =>
            it.events.some(
              (one) => one.name === "core.run.succeeded" || one.name === "core.run.failed",
            ),
          )
          assert.notInclude(JSON.stringify(view.events), SECRET, id)
        }
        const succeeded = (yield* events.view({ root: says, names: ["core.run.succeeded"] }))
          .events[0]
        assert.deepStrictEqual(succeeded?.data.outputs, { summary: "answered for •••" })
        const failed = (yield* events.view({ root: refused, names: ["core.run.failed"] })).events[0]
        assert.strictEqual(failed?.data.reason, "refused for •••")

        // The notices.
        const notices = yield* eventually(first(client.WatchNotifications()), (all) =>
          [refused, dies].every((id) => all.some((one) => one.key === `run:${id}`)),
        )
        assert.notInclude(JSON.stringify(notices), SECRET)
      }),
    ),
  )

  // A defect's first line becomes the run's error: the store scrubs it before it keeps it.
  it.live("is never in the error of a run that died on a defect", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* keepSecret
        yield* registerAcme(LEAKY)
        const id = yield* launch(ctx, "dies")
        const failed = yield* runWhen(ctx, id, statusIs("failed"))
        assert.strictEqual(keyOf(failed.error), "core.run.unexpected")
        assert.notInclude(JSON.stringify(failed.error), SECRET)
        assert.notInclude(yield* failedOnDisk(ctx.home, id), SECRET)
      }),
    ),
  )

  // A kind's own failure: the store scrubs it before it keeps and serves it.
  it.live("is never in the error a kind failed with", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* keepSecret
        yield* registerAcme(LEAKY)
        const id = yield* launch(ctx, "refused")
        const failed = yield* runWhen(ctx, id, statusIs("failed"))
        assert.notInclude(JSON.stringify(failed.error), SECRET)
        assert.notInclude(yield* failedOnDisk(ctx.home, id), SECRET)
      }),
    ),
  )
})

describe("what Daive saw a run do", () => {
  /** A body whose session plays `edit-after-check` to its end, then does `then`. */
  const editsThen =
    (then: (scope: RunScope) => Effect.Effect<void>): Body =>
    (scope) =>
      Effect.gen(function* () {
        const session = yield* Effect.orDie(scope.openSession({ permissionMode: "default" }))
        const ended = yield* Effect.forkChild(
          session.watch.pipe(
            Stream.takeUntil((entry) => entry.event._tag === "TurnFinished"),
            Stream.runDrain,
            Effect.orDie,
          ),
          { startImmediately: true },
        )
        yield* Effect.orDie(session.send("/conversation edit-after-check"))
        yield* Fiber.join(ended)
        yield* then(scope)
      })

  const stale = (run: Run) => [run.receipt?.signal, run.receipt?.files, run.receipt?.editedAfter]

  it.live(
    "a run that ends keeps its sessions' receipt, where its folder began and what changed since",
    () =>
      withApp((ctx) =>
        Effect.gen(function* () {
          const head = yield* git(ctx.folder, ["rev-parse", "HEAD"]).pipe(
            Effect.map((out) => out.trim()),
            Effect.provide(WorkspacePortsAt(ctx.home)),
          )
          yield* registerAcme({
            edits: editsThen(() =>
              // Someone else in the folder: git counts it, the receipt does not.
              Effect.sync(() => writeFileSync(`${ctx.folder}/README.md`, "# api, edited\n")),
            ),
            stops: editsThen(() => Effect.never),
            abandons: editsThen(() => Effect.never),
          })

          const id = yield* launch(ctx, "edits")
          const done = yield* runWhen(ctx, id, statusIs("succeeded"))
          assert.deepStrictEqual(stale(done), ["stale", 3, ["billing/invoice.mjs"]])
          assert.strictEqual(done.base, head)
          assert.deepStrictEqual(done.changed, {
            files: 4,
            untracked: 3,
            additions: 1,
            deletions: 1,
          })
          // In the lists too, never with a command.
          const [listed] = yield* first(ctx.client.WatchRuns({ limit: 1 }))
          assert.deepStrictEqual(listed?.receipt, done.receipt)
          assert.notInclude(readFileSync(`${ctx.home}/runs/${id}.json`, "utf8"), "node --test")

          // Its folder has changes now: the next run counts nothing from git, and keeps its receipt.
          const stopped = yield* launch(ctx, "stops")
          const [session] = (yield* runWhen(ctx, stopped, (run) => run.sessions.length === 1))
            .sessions
          yield* eventually(sessionOf(session ?? ""), (held) => held.receipt?.signal === "stale")
          yield* ctx.client.StopRun({ id: stopped })
          const cancelled = yield* runWhen(ctx, stopped, statusIs("cancelled"))
          assert.deepStrictEqual(
            [cancelled.base, cancelled.changed, ...stale(cancelled)],
            [null, null, "stale", 3, ["billing/invoice.mjs"]],
          )

          const abandoned = yield* launch(ctx, "abandons")
          const opened = yield* runWhen(ctx, abandoned, (run) => run.sessions.length === 1)
          yield* eventually(
            sessionOf(opened.sessions[0] ?? ""),
            (held) => held.receipt?.signal === "stale",
          )
          yield* ctx.client.AbandonRun({ id: abandoned })
          const left = yield* runWhen(ctx, abandoned, statusIs("cancelled"))
          assert.deepStrictEqual(stale(left), ["stale", 3, ["billing/invoice.mjs"]])
        }),
      ),
  )

  it.live("a run that opened no session has no receipt", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* registerAcme({ ok: (scope) => scope.log("all good") })
        const id = yield* launch(ctx, "ok")
        const done = yield* runWhen(ctx, id, statusIs("succeeded"))
        assert.deepStrictEqual([done.receipt, done.changed], [null, null])
        assert.isString(done.base)
      }),
    ),
  )
})

describe("the runs of a rule", () => {
  it.live("are listed by the rule, or by every rule of its owner, and no other", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* registerAcme({ quick: () => Effect.void })
        const launcher = yield* Launcher
        const firing = (event: string) => ({
          event,
          depth: 1,
          target: { kind: WORKSPACE_KIND, id: ctx.workspace },
        })
        const byRule = (rule: Rule, event: string) =>
          Effect.flatMap(keptAlone(rule), (kept) => launcher.launchByRule(kept, firing(event)))
        const mine = yield* byRule(ruleOn(acme("quick")), "ev-1")
        const other = yield* byRule({ ...ruleOn(acme("quick")), id: "r-2" }, "ev-2")
        const theirs = yield* byRule({ ...ruleOn(acme("quick")), owner: "probe" }, "ev-3")
        const byMe = yield* launch(ctx, "quick")
        const all = [mine.id, other.id, theirs.id, byMe]
        // Every run is there, then each rule's alone.
        yield* listed(ctx, {}, (ids) => all.every((id) => ids.includes(id)))
        assert.deepStrictEqual(yield* listed(ctx, { rule: { owner: "core", id: "r-1" } }), [
          mine.id,
        ])
        assert.sameMembers(
          [...(yield* listed(ctx, { rule: { owner: "core" } }))],
          [mine.id, other.id],
        )
        assert.deepStrictEqual(yield* listed(ctx, { rule: { owner: "probe", id: "r-1" } }), [
          theirs.id,
        ])
        assert.deepStrictEqual(yield* listed(ctx, { rule: { owner: "nobody" } }), [])
      }),
    ),
  )
})
