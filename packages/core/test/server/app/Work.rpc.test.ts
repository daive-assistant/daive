import {
  type CatalogSnapshot,
  keyedAfter,
  literal,
  ME_GRANT,
  NO_CHOICES,
  plan,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
  type WorkNode,
  type WorkRoot,
  type Workspace,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Queue, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf, taskLabelled, tasksWhen } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

/*
 * The tree of the work over RPC (spec 04, step 7): its four roots, what `why` says, a run of the
 * session kind folded into its session, then `StopWork` on each kind of node.
 */

// Real git on a real repository, and real timers: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** An agent in the background that started a command of its own, then the tests Claude waits on. */
const BUSY = conversation("work-busy", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Reviewer",
        detail: "general-purpose",
        steps: [
          step.task({
            kind: "shell",
            label: "rg catch",
            steps: [step.waitCue({ name: "never" })],
          }),
          step.waitCue({ name: "never" }),
        ],
      }),
      step.task({
        kind: "shell",
        label: "pnpm test",
        background: false,
        steps: [step.waitCue({ name: "never" })],
      }),
      step.say("The tests ran."),
    ],
  ],
})

/** The core's client, as the web interface holds it. */
type Client = Effect.Success<typeof coreClient>

interface Ctx {
  readonly client: Client
  readonly workspace: string
  /** The id of each session a run of `acme:works` opened, in order. */
  readonly opened: Queue.Queue<string>
}

/** The nodes under `root` once `when` holds of them, folded as the web folds them. */
const workWhen = (
  client: Client,
  root: WorkRoot,
  when: (nodes: ReadonlyMap<string, WorkNode>) => boolean,
) =>
  first(
    Stream.scan(
      client.WatchWork({ root }),
      (): ReadonlyMap<string, WorkNode> => new Map(),
      (held, change) => keyedAfter(held, change),
    ),
    when,
  ).pipe(Effect.timeout("15 seconds"))

/** The node of `nodes` whose title is the literal `label`. */
const titled = (nodes: ReadonlyMap<string, WorkNode>, label: string) =>
  [...nodes.values()].find((node) => "literal" in node.title && node.title.literal === label)

/** The one action of `acme`: on a workspace, it opens a session and works until it is stopped. */
const works = (opened: Queue.Queue<string>): ActionKind => ({
  kind: "acme",
  label: literal("Acme"),
  definitions: Stream.concat(
    Stream.make([
      {
        name: "works",
        label: literal("Works"),
        description: literal("Works"),
        inputs: [],
        outputs: [],
        bindings: [{ kind: WORKSPACE_KIND }],
        effects: "read" as const,
        issues: [],
      },
    ]),
    Stream.never,
  ),
  start: (scope) =>
    Effect.gen(function* () {
      const session = yield* Effect.orDie(scope.openSession({ permissionMode: "default" }))
      yield* Queue.offer(opened, session.id)
      yield* Effect.never
    }),
})

/** Launches `subject` on the workspace as the dialog would, planned as it plans. */
const launch = (ctx: Ctx, subject: Subject) =>
  Effect.gen(function* () {
    const { client } = ctx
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
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* client.Launch({ request: planned.request })).run
  })

/** The real app on a temporary home, with the repository `api` as a workspace and `acme` registered. */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-work-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const opened = yield* Queue.unbounded<string>()
      yield* (yield* Catalog).registerActionKind("acme", works(opened))
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* first(client.WatchWorkspaces(), (it) => it.some((one) => one.id === id))
      return yield* test({ client, workspace: id, opened })
    }).pipe(Effect.provide(TestApp({ home, conversations: [BUSY] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** A run of `acme:works` whose session works `work-busy`, once its agent's command started. */
const busyRun = (ctx: Ctx) =>
  Effect.gen(function* () {
    const run = yield* launch(ctx, { kind: "acme", name: "works" })
    const session = yield* Queue.take(ctx.opened)
    yield* ctx.client.SendToSession({ id: session, text: "/conversation work-busy" })
    yield* tasksWhen(
      ctx.client.WatchSessionTasks({ id: session }),
      (held) => taskLabelled(held, "rg catch") !== undefined && held.holdup !== null,
    ).pipe(Effect.timeout("15 seconds"))
    return { run: run.id, session }
  })

describe("the tree of the work", () => {
  it.live("Live shows run › session › agent › command, and why names the command", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const { run, session } = yield* busyRun(ctx)
        const nodes = yield* workWhen(client, { _tag: "Live" }, (nodes) => {
          const why = nodes.get(`session:${session}`)?.why
          return why != null && "key" in why && why.key === "core.work.runningOn"
        })
        const reviewer = titled(nodes, "Reviewer")
        const rg = titled(nodes, "rg catch")
        assert.strictEqual(nodes.get(`run:${run}`)?.parent, null)
        assert.strictEqual(nodes.get(`session:${session}`)?.parent, `run:${run}`)
        assert.strictEqual(reviewer?.parent, `session:${session}`)
        assert.strictEqual(rg?.parent, reviewer?.id)
        assert.deepStrictEqual(
          [reviewer?.kind, reviewer?.state, rg?.kind, rg?.state],
          ["agent", "working", "shell", "working"],
        )
        assert.deepStrictEqual(nodes.get(`session:${session}`)?.why, {
          key: "core.work.runningOn",
          params: { label: "pnpm test" },
        })
        assert.deepStrictEqual(nodes.get(`session:${session}`)?.can, ["stop", "background"])
        // The foreground command is what Claude waits on, not a node.
        assert.isUndefined(titled(nodes, "pnpm test"))

        // The four roots: the run and the session hold what is under them, the workspace too.
        const underRun = yield* workWhen(client, { _tag: "Run", id: run }, (it) => it.size === 4)
        assert.sameMembers(
          [...underRun.keys()],
          [`run:${run}`, `session:${session}`, reviewer?.id ?? "", rg?.id ?? ""],
        )
        const underSession = yield* workWhen(
          client,
          { _tag: "Session", id: session },
          (it) => it.size === 3,
        )
        assert.isFalse(underSession.has(`run:${run}`))
        const inWorkspace = yield* workWhen(
          client,
          { _tag: "Workspace", id: ctx.workspace },
          (it) => it.has(`run:${run}`),
        )
        assert.isTrue(inWorkspace.has(rg?.id ?? ""))
        const elsewhere = yield* workWhen(client, { _tag: "Workspace", id: "nowhere" }, () => true)
        assert.strictEqual(elsewhere.size, 0)
        // A session or a run Daive does not hold is refused.
        const unknown = yield* Effect.flip(
          Stream.runHead(client.WatchWork({ root: { _tag: "Session", id: "no-such" } })),
        )
        assert.isDefined(keyOf(unknown))
        yield* client.StopWork({ id: `run:${run}` })
      }),
    ),
  )

  it.live("a session opened by the dialog has no line of its run above it", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const run = yield* launch(ctx, { kind: "session", name: "new" })
        const done = yield* first(
          client.WatchRun({ id: run.id }),
          (it) => it.sessions.length === 1 && it.status === "succeeded",
        ).pipe(Effect.timeout("15 seconds"))
        const session = done.sessions[0] ?? ""
        const nodes = yield* workWhen(client, { _tag: "Live" }, (it) =>
          it.has(`session:${session}`),
        )
        assert.isFalse(nodes.has(`run:${run.id}`))
        assert.strictEqual(nodes.get(`session:${session}`)?.parent, null)
        // Asked by its run, the tree is its session's.
        const underRun = yield* workWhen(client, { _tag: "Run", id: run.id }, (it) => it.size > 0)
        assert.deepStrictEqual([...underRun.keys()], [`session:${session}`])
      }),
    ),
  )
})

describe("StopWork", () => {
  it.live("stops a task, a session's turn, my command and a run, each as its kind stops", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const { client } = ctx
        const { run, session } = yield* busyRun(ctx)
        const live = yield* workWhen(
          client,
          { _tag: "Session", id: session },
          (it) => titled(it, "rg catch") !== undefined,
        )
        const reviewer = titled(live, "Reviewer")
        const rg = titled(live, "rg catch")
        if (reviewer === undefined || rg === undefined) return yield* Effect.die("no tasks")

        // The session's turn: Claude no longer waits, the session stays, and so do its tasks.
        const held = yield* HeldSessions
        const background = (yield* held.get(session)).background ?? 0
        yield* client.StopWork({ id: `session:${session}` })
        yield* first(client.WatchSessions(), (all) =>
          all.some((one) => one.id === session && one.status !== "running"),
        ).pipe(Effect.timeout("15 seconds"))
        const after = yield* workWhen(
          client,
          { _tag: "Session", id: session },
          (it) => it.has(reviewer.id) && it.has(rg.id),
        )
        assert.deepStrictEqual(
          [after.get(reviewer.id)?.state, after.get(rg.id)?.state],
          ["working", "working"],
        )
        assert.strictEqual((yield* held.get(session)).background, background)
        assert.isAbove(background, 0)

        // A task, and what it started.
        yield* client.StopWork({ id: reviewer.id })
        const stopped = yield* workWhen(
          client,
          { _tag: "Session", id: session },
          (it) => it.get(reviewer.id)?.state === "stopped" && it.get(rg.id)?.state === "stopped",
        )
        assert.deepStrictEqual(stopped.get(reviewer.id)?.can, [])
        // Ended: a second Stop says so.
        assert.strictEqual(
          keyOf(yield* Effect.flip(client.StopWork({ id: reviewer.id }))),
          "core.work.cannotStop",
        )

        // My command, in a session of my own.
        const { cwd } = yield* held.get(session)
        const mine = yield* held.create({ grant: ME_GRANT, cwd })
        yield* client.RunCommand({ id: mine.id, command: "sleep 30" })
        const command = `task:${mine.id}/command`
        yield* workWhen(client, { _tag: "Session", id: mine.id }, (it) => it.has(command))
        yield* client.StopWork({ id: command })
        yield* workWhen(client, { _tag: "Session", id: mine.id }, (it) => !it.has(command))

        // The run: cancelled, as its Stop does.
        yield* client.StopWork({ id: `run:${run}` })
        yield* first(client.WatchRun({ id: run }), (it) => it.status === "cancelled").pipe(
          Effect.timeout("15 seconds"),
        )
        assert.strictEqual(
          keyOf(yield* Effect.flip(client.StopWork({ id: `run:${run}` }))),
          "core.work.cannotStop",
        )

        // What is no node: an id that does not read, a step, a task nobody knows.
        for (const id of ["nonsense", "step:one", `task:${session}/no-such`, "run:no-such"]) {
          assert.strictEqual(
            keyOf(yield* Effect.flip(client.StopWork({ id }))),
            "core.work.unknownNode",
            id,
          )
        }
      }),
    ),
  )
})
