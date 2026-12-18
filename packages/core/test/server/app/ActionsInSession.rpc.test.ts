import {
  type ActionDef,
  type CatalogSnapshot,
  type Grant,
  literal,
  ME_GRANT,
  NO_CHOICES,
  plan,
  type Run,
  type SessionSpec,
  type Subject,
  subjectKey,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { LAUNCH_TEXTS, Launcher } from "../../../src/server/runs/index.ts"
import { ClaudeCodeCalls, coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** A tool of the core, as a scripted conversation calls it. */
const core = <P>(name: string) =>
  ({ _tag: "ToolRef" as const, fullName: `core_${name}` }) as {
    readonly _tag: "ToolRef"
    readonly fullName: string
    readonly "~input"?: P
  }

const FIND = conversation("find", {
  turns: [[step.callDaive(core<{ query?: string }>("find_actions"), {}), step.say("Found.")]],
})
const FIND_SLOW = conversation("find-slow", {
  turns: [
    [step.callDaive(core<{ query?: string }>("find_actions"), { query: "SLOW" }), step.say(".")],
  ],
})
const RUNS_NOW = conversation("runs-now", {
  turns: [[step.callDaive(core<{ wait?: number }>("runs"), {}), step.say("Read.")]],
})
const RUNS_WAIT = conversation("runs-wait", {
  turns: [[step.callDaive(core<{ wait?: number }>("runs"), { wait: 20 }), step.say("Read.")]],
})
const RUNS_OTHER = conversation("runs-other", {
  turns: [
    [
      step.callDaive(core<{ runs?: ReadonlyArray<string> }>("runs"), { runs: ["nope"] }),
      step.say("."),
    ],
  ],
})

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

const definition = (name: string, description: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(description),
  inputs: [
    {
      name: "note",
      type: "string",
      label: literal("Note"),
      help: literal("What to say."),
      required: false,
    },
  ],
  outputs: [],
  bindings: [{ kind: "probe.thing" }],
  effects: "read",
  issues: [],
})

/** `quick` ends at once, `slow` after a moment; `hidden` is not listed (a script's test). */
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  definitions: Stream.concat(
    Stream.make([definition("quick", "Ends at once."), definition("slow", "Takes a moment.")]),
    Stream.never,
  ),
  unlisted: Stream.concat(Stream.make([definition("hidden", "Not listed.")]), Stream.never),
  start: (scope) => (scope.run.subject.name === "slow" ? Effect.sleep("2500 millis") : Effect.void),
}

const withApp = <A, E, R>(test: (folder: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-ais-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      const catalog = yield* Catalog
      yield* catalog.registerTargetKind("probe", thingKind(id))
      yield* catalog.registerActionKind("probe", probeKind)
      return yield* test(`${root}/home/user-home/api`)
    }).pipe(
      Effect.provide(
        TestApp({
          home: `${root}/home`,
          conversations: [FIND, FIND_SLOW, RUNS_NOW, RUNS_WAIT, RUNS_OTHER],
        }),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The request the launch dialog would send for `subject` on the thing. */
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

/** How many turns each session played so far: its conversation is watched from its start. */
const played = new Map<string, number>()

/** Plays the conversation `name` in the session `id`; what the last call of a tool answered. */
const answerOf = (id: string, name: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const turns = (played.get(id) ?? 0) + 1
    played.set(id, turns)
    yield* client.SendToSession({ id, text: `/conversation ${name}` })
    let finished = 0
    const entries = yield* client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
      Stream.runCollect,
    )
    const results = [...entries].flatMap(({ event }) =>
      event._tag === "ToolResult" ? [{ isError: event.isError, text: event.text }] : [],
    )
    const last = results.at(-1)
    return last === undefined ? yield* Effect.die("no tool result") : last
  })

/** A session opened as `spec` says, in `folder`. */
const opened = (folder: string, spec: Partial<SessionSpec> & { readonly grant: Grant }) =>
  Effect.flatMap(HeldSessions, (held) => held.create({ cwd: folder, ...spec }))

describe("Claude sees my actions and my runs", () => {
  it.live(
    "lists my actions in a session I opened, never the core's session kind nor an unlisted one",
    () =>
      withApp((folder) =>
        Effect.gen(function* () {
          yield* requestFor({ kind: "probe", name: "quick" })
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          const answer = yield* answerOf(id, "find")
          assert.isFalse(answer.isError)
          const found = JSON.parse(answer.text)
          assert.deepStrictEqual(
            found.actions.map((one: { action: string }) => one.action),
            ["probe:quick", "probe:slow"],
          )
          assert.strictEqual(found.total, 2)
          assert.deepStrictEqual(found.actions[0], {
            action: "probe:quick",
            label: "quick",
            description: "Ends at once.",
            inputs: [
              { name: "note", type: "string", required: false, description: "What to say." },
            ],
            worksOn: ["probe.thing"],
            writesOutside: false,
          })
          const process = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
          assert.includeMembers(process?.tools.map((tool) => tool.name) ?? [], [
            "core_find_actions",
            "core_runs",
          ])

          const slow = JSON.parse((yield* answerOf(id, "find-slow")).text)
          assert.deepStrictEqual(
            slow.actions.map((one: { action: string }) => one.action),
            ["probe:slow"],
          )
        }),
      ),
  )

  it.live("gives the tools to no session I did not open myself, even one that names them", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const notMine: ReadonlyArray<Partial<SessionSpec> & { readonly grant: Grant }> = [
          // A run's session of an agent.
          { grant: ME_GRANT, run: "run-1", action: "agent:review", tools: ["core_find_actions"] },
          // An Author's, with the tools it is given by name.
          { grant: ME_GRANT, daiveTools: ["core_find_actions", "core_runs"] },
          // A plugin's, outside of any run.
          { grant: ME_GRANT, origin: { plugin: "probe", kind: "thing" } },
          // A rule's.
          { grant: { ...ME_GRANT, behind: "rule", gesture: false } },
          // A run launched from a session, which I confirmed but did not write.
          { grant: { ...ME_GRANT, gesture: false }, run: "run-2", action: "session:new" },
        ]
        for (const spec of notMine) {
          const { id } = yield* opened(folder, spec)
          const answer = yield* answerOf(id, "find")
          assert.isTrue(answer.isError, JSON.stringify(spec))
          const process = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
          assert.notInclude(
            process?.tools.map((tool) => tool.name) ?? [],
            "core_find_actions",
            JSON.stringify(spec),
          )
        }
      }),
    ),
  )

  it.live("reads the runs launched from its session, waits for them, and refuses another's", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const empty = JSON.parse((yield* answerOf(id, "runs-now")).text)
        assert.deepStrictEqual(empty, { runs: [], next: LAUNCH_TEXTS.ended })

        const launcher = yield* Launcher
        const run: Run = yield* launcher.launch(
          yield* requestFor({ kind: "probe", name: "slow" }),
          {
            _tag: "Session",
            session: id,
            toolUse: null,
            by: "me",
          },
        )
        // Another run, mine from nowhere: never one of this conversation's.
        yield* launcher.launch(yield* requestFor({ kind: "probe", name: "quick" }), { _tag: "Me" })

        const waited = JSON.parse((yield* answerOf(id, "runs-wait")).text)
        assert.deepStrictEqual(
          waited.runs.map((one: { run: string }) => one.run),
          [run.id],
        )
        assert.strictEqual(waited.runs[0].status, "succeeded")
        assert.strictEqual(waited.runs[0].action, "probe:slow")
        assert.strictEqual(waited.runs[0].target, "thing#1")
        assert.strictEqual(waited.runs[0].page, `/runs/${run.id}`)
        assert.strictEqual(waited.next, LAUNCH_TEXTS.ended)

        const other = yield* answerOf(id, "runs-other")
        assert.isTrue(other.isError)
        assert.include(other.text, LAUNCH_TEXTS.notYours("nope"))
      }),
    ),
  )
})
