import {
  type ActionDef,
  type CatalogSnapshot,
  type LaunchRequest,
  literal,
  NO_CHOICES,
  type Notification,
  type PermissionMode,
  plan,
  type Rule,
  type Run,
  type RunSummary,
  type Session,
  type Subject,
  subjectKey,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { RUN_NOTICE_KIND } from "../../../src/server/notifications/index.ts"
import { Launcher, RUN_NOTICE_KINDS } from "../../../src/server/runs/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { keptAlone } from "../../ruleKit.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/**
 * The launch over WebSocket, the real app on an ephemeral port, its Claude Code scripted. Its
 * home is `<root>/home`; the repository `api` is in the person's home folder, added as a
 * workspace. The test registers, as the plugin `probe`, a kind of target (things, each in that
 * workspace) and a kind of action, the way a plugin's layer does.
 */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-run-rpc-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* registerProbe(id)
      return yield* test(id)
    }).pipe(Effect.provide(TestApp({ home: `${root}/home` })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** A thing of the test plugin `probe`, in the workspace the test added. */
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
  effects: "read",
  issues: [],
})

/**
 * The kind `probe`: `open` opens one session asking for the mode that does the most without me;
 * `ask` asks me to confirm a step of its own, then ends.
 */
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  definitions: Stream.concat(Stream.make([definition("open"), definition("ask")]), Stream.never),
  start: (scope) =>
    scope.run.subject.name === "open"
      ? Effect.asVoid(Effect.orDie(scope.openSession({ permissionMode: "auto" })))
      : Effect.asVoid(
          scope.confirm({
            preview: {
              operation: "probe.step",
              label: literal("A step"),
              target: null,
              text: null,
              facts: [],
            },
          }),
        ),
}

const registerProbe = (workspace: string) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    yield* catalog.registerActionKind("probe", probeKind)
  })

const OPEN: Subject = { kind: "probe", name: "open" }
const ASK: Subject = { kind: "probe", name: "ask" }

/** The request the launch dialog would send for `subject` on the thing, planned as it plans. */
const requestFor = (subject: Subject) =>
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
    return planned.request
  })

/** The run `id` once `when` holds of it. */
const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchRun({ id }), when))

const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"

/** The session of the run `run`, as the sessions list it. */
const sessionOf = (run: Run) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === run.sessions[0]),
    )
    const session = all.find((one) => one.id === run.sessions[0])
    if (session === undefined) return yield* Effect.die("no session")
    return session
  })

/** The core's notice about the run `id` once `when` holds of it. */
const noticeOf = (id: string, when: (notice: Notification) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchNotifications(), (all: ReadonlyArray<Notification>) =>
      all.some((one) => one.key === `run:${id}` && when(one)),
    )
    return all.find((one) => one.key === `run:${id}` && when(one)) as Notification
  })

const ruleOn = (subject: Subject): Rule => ({
  id: "r-1",
  name: "On a thing",
  enabled: true,
  on: ["probe.thing.changed"],
  where: {},
  subject,
  inputs: {},
  owner: "core",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: { at: 0, saw: null },
})

describe("a launch over WebSocket", () => {
  it("tells only of the kinds of notice the core declares", () => {
    assert.deepStrictEqual([...RUN_NOTICE_KINDS].sort(), Object.values(RUN_NOTICE_KIND).sort())
  })

  it.live("opens a scripted session on the target and ends succeeded, told and recorded", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { run } = yield* client.Launch({ request: yield* requestFor(OPEN) })
        assert.deepStrictEqual(run.launchedBy, { _tag: "Me" })
        assert.deepStrictEqual(run.targets, {
          target: [{ kind: "probe.thing", id: "1", label: "thing#1" }],
        })

        const done = yield* runWhen(run.id, ended)
        assert.strictEqual(done.status, "succeeded")
        assert.strictEqual(done.sessions.length, 1)
        // The session is the run's, opened through the sessions, with the mode its kind asked.
        const session = yield* sessionOf(done)
        assert.strictEqual(session.run, run.id)
        assert.strictEqual(session.permissionMode, "auto")

        // Listed with the runs, and told to me by the core, by references only.
        const listed = yield* first(client.WatchRuns({ limit: 10 }), (all) =>
          all.some((one: RunSummary) => one.id === run.id),
        )
        assert.deepStrictEqual(
          listed.map((one) => [one.id, one.status]),
          [[run.id, "succeeded"]],
        )
        const told = yield* noticeOf(run.id, (one) => one.kind === "run.succeeded")
        assert.deepStrictEqual(
          [told.source, told.href, keyOf(told.title)],
          ["core", `/runs/${run.id}`, "core.run.noticeSucceeded"],
        )

        // The core's events of the run, and of its session, scoped to the run.
        const events = yield* Events
        const expected = ["core.run.queued", "core.run.succeeded", "core.session.started"]
        const view = yield* eventually(events.view({ root: run.id }), (it) =>
          expected.every((name) => it.events.some((one) => one.name === name)),
        )
        const names = new Set(view.events.map((one) => one.name))
        for (const name of expected) assert.isTrue(names.has(name), name)
        const started = view.events.find((one) => one.name === "core.session.started")
        assert.deepStrictEqual(started?.scope, { run: run.id, root: run.id, session: session.id })
      }),
    ),
  )

  it.live("refused, leaves no run behind", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const request = yield* requestFor(OPEN)
        // What was seen differs from what would run: refused, and nothing is recorded.
        const changed: LaunchRequest = { ...request, seen: "something else" }
        const refused = yield* Effect.flip(client.Launch({ request: changed }))
        assert.strictEqual(refused._tag, "LaunchRefused")
        const unknown = yield* Effect.flip(
          client.Launch({ request: { ...request, subject: { kind: "probe", name: "gone" } } }),
        )
        assert.strictEqual(unknown._tag, "LaunchRefused")
        assert.deepStrictEqual(yield* first(client.WatchRuns({ limit: 10 })), [])
        const events = yield* Events
        const view = yield* events.view({ owner: "core", names: ["core.run.queued"] })
        assert.deepStrictEqual(view.events, [])
      }),
    ),
  )

  it.live("a run that asks me waits, told; once it no longer does, the notice is read", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const asking = (id: string) =>
          runWhen(id, (it) => it.waits.some((wait) => wait._tag === "Confirm"))

        const { run } = yield* client.Launch({ request: yield* requestFor(ASK) })
        const waiting = yield* asking(run.id)
        assert.deepStrictEqual([waiting.status, waiting.waitingForMe], ["waiting", true])
        const told = yield* noticeOf(run.id, (one) => one.kind === "run.waiting")
        assert.isNull(told.readAt)
        const wait = waiting.waits.find((one) => one._tag === "Confirm")
        yield* client.AnswerWait({
          run: run.id,
          wait: wait?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        assert.strictEqual((yield* runWhen(run.id, ended)).status, "succeeded")

        // Stopped while it waits: no notice says it was cancelled, the one that said it waits is read.
        const other = (yield* client.Launch({ request: yield* requestFor(ASK) })).run
        yield* asking(other.id)
        yield* noticeOf(other.id, (one) => one.kind === "run.waiting" && one.readAt === null)
        yield* client.StopRun({ id: other.id })
        assert.strictEqual(
          (yield* runWhen(other.id, (it) => it.endedAt !== null)).status,
          "cancelled",
        )
        const read = yield* noticeOf(
          other.id,
          (one) => one.kind === "run.waiting" && one.readAt !== null,
        )
        assert.isNotNull(read.readAt)
      }),
    ),
  )

  it.live("a rule's run launched alone opens its sessions in my default mode at most", () =>
    withApp(() =>
      Effect.gen(function* () {
        const launcher = yield* Launcher
        const client = yield* coreClient
        const modeOf = (run: Run) =>
          Effect.map(
            Effect.flatMap(
              runWhen(run.id, (it) => it.sessions.length > 0),
              sessionOf,
            ),
            (session): PermissionMode => session.permissionMode,
          )
        const firing = { event: "ev-1", depth: 1, target: THING }

        // Alone: my default mode, whatever its kind asks for.
        const alone = yield* launcher.launchByRule(yield* keptAlone(ruleOn(OPEN)), firing)
        assert.strictEqual(yield* modeOf(alone), "default")

        // Released by me: the kind's own.
        const released = yield* launcher.launchByRule(ruleOn(OPEN), {
          ...firing,
          event: "ev-2",
          released: true,
        })
        assert.strictEqual(yield* modeOf(released), "auto")

        // The cap is the mode I chose in Settings › Sessions.
        const preferences = yield* first(client.WatchPreferences())
        yield* client.SetPreferences({
          patch: { sessions: { ...preferences.sessions, permissionMode: "acceptEdits" } },
        })
        const later = yield* launcher.launchByRule(ruleOn(OPEN), { ...firing, event: "ev-3" })
        assert.strictEqual(yield* modeOf(later), "acceptEdits")
      }),
    ),
  )
})
