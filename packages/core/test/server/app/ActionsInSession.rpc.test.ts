import {
  type ActionDef,
  type CatalogSnapshot,
  type Grant,
  type LaunchRequest,
  literal,
  ME_GRANT,
  NO_CHOICES,
  type PermissionRequest,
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
import { Effect, Exit, Fiber, FileSystem, Stream } from "effect"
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
  // `thing#1` names the thing 1.
  parse: (text) =>
    Effect.succeed(text.startsWith("thing#") ? { kind: "probe.thing", id: text.slice(6) } : null),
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

/** One Daive on the home of `root`, whose workspace `api` holds the probe's things. */
const daiveAt = <A, E, R>(root: string, test: (folder: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const known = (yield* first(client.WatchWorkspaces())).find((one) => one.name === "api")
    const id = known?.id ?? (yield* client.AddWorkspace({ path: "~/api" })).id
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
    Effect.scoped,
  )

/** A root folder whose home holds the git repository `api`. */
const rootWithRepo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-ais-" }))
  yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
  yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
  return root
})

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

/** Sends `text` to the session `id` and plays its turn; what the last call of a tool answered. */
const said = (id: string, text: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const turns = (played.get(id) ?? 0) + 1
    played.set(id, turns)
    yield* client.SendToSession({ id, text })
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

/** Claude's call of `core_launch` with `input`, as the default conversation makes it. */
const launchCall = (input: Record<string, unknown>) => `call core_launch ${JSON.stringify(input)}`

/** The launch card the session `id` shows, once it shows one. */
const cardOf = (id: string) =>
  Effect.gen(function* () {
    const held = yield* HeldSessions
    const session = yield* first(held.changes, (all) =>
      all.some((one) => one.id === id && one.pending.some((it) => it.launch !== undefined)),
    )
    const card = session
      .find((one) => one.id === id)
      ?.pending.find((it: PermissionRequest) => it.launch !== undefined)
    return card === undefined ? yield* Effect.die("no card") : card
  })

/** The requests the card shows as Claude wrote it. */
const asWritten = (card: PermissionRequest): ReadonlyArray<LaunchRequest> =>
  card.launch?.planned.map((one) => one.request) ?? []

/** The runs launched from the card `card`. */
const runsOfCard = (card: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchRuns({ limit: 100 }))
    return all.filter((run) => run.launchedBy._tag === "Session" && run.launchedBy.toolUse === card)
  })

describe("Claude launches, I confirm", () => {
  it.live("launches on my yes, and a quick end comes back in the call, told", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const call = yield* Effect.forkChild(
          said(
            id,
            launchCall({
              action: "probe:quick",
              targets: ["thing#1"],
              inputs: { note: "hi" },
              why: "Check the thing.",
              wait: 10,
            }),
          ),
        )
        const card = yield* cardOf(id)
        assert.deepStrictEqual(card.grants, [])
        assert.strictEqual(card.launch?.why, "Check the thing.")
        assert.deepStrictEqual(card.launch?.asked.targets, [
          { kind: "probe.thing", id: "1", label: "thing#1" },
        ])
        assert.strictEqual(card.launch?.planned[0]?.request.session, id)
        // Nothing launches before my answer, and the card is never answered as a permission.
        assert.lengthOf(yield* runsOfCard(card.id), 0)
        const asPermission = yield* Effect.exit(
          client.AnswerPermission({ id, requestId: card.id, decision: { _tag: "Allow" } }),
        )
        assert.isTrue(Exit.isFailure(asPermission))

        const { runs } = yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: asWritten(card) },
        })
        assert.lengthOf(runs, 1)
        const answer = yield* Fiber.join(call)
        assert.isFalse(answer.isError, answer.text)
        const read = JSON.parse(answer.text)
        assert.deepStrictEqual(read.changed, [])
        assert.strictEqual(read.runs[0].status, "succeeded")
        assert.strictEqual(read.next, LAUNCH_TEXTS.ended)

        const run = yield* first(client.WatchRun({ id: runs[0]?.id ?? "" }))
        assert.deepStrictEqual(run.launchedBy, {
          _tag: "Session",
          session: id,
          toolUse: card.id,
          by: "claude",
        })
        assert.isNull(run.parent)
        assert.isFalse(run.grant.gesture)
        assert.strictEqual(run.tell, "told")
        assert.strictEqual(run.request.session, id)
      }),
    ),
  )

  it.live("two answers at once launch once", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const call = yield* Effect.forkChild(
          said(id, launchCall({ action: "probe:quick", targets: ["thing#1"], why: "Go." })),
        )
        const card = yield* cardOf(id)
        const answer = () =>
          Effect.exit(
            client.AnswerLaunch({
              session: id,
              card: card.id,
              answer: { _tag: "Launch", requests: asWritten(card) },
            }),
          )
        const both = yield* Effect.all([answer(), answer()], { concurrency: "unbounded" })
        assert.strictEqual(both.filter(Exit.isSuccess).length, 1)
        yield* Fiber.join(call)
        assert.lengthOf(yield* runsOfCard(card.id), 1)
      }),
    ),
  )

  it.live("launches none of three when one is refused, and the card stays answerable", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const call = yield* Effect.forkChild(
          said(
            id,
            launchCall({
              action: "probe:quick",
              targets: ["thing#1", "thing#2", "thing#3"],
              why: "All three.",
            }),
          ),
        )
        const card = yield* cardOf(id)
        const written = asWritten(card)
        assert.lengthOf(written, 3)
        const refused = yield* Effect.exit(
          client.AnswerLaunch({
            session: id,
            card: card.id,
            answer: {
              _tag: "Launch",
              requests: written.map((one, index) => (index === 1 ? { ...one, seen: "x" } : one)),
            },
          }),
        )
        assert.isTrue(Exit.isFailure(refused))
        assert.lengthOf(yield* runsOfCard(card.id), 0)
        const again = yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: written },
        })
        assert.lengthOf(again.runs, 3)
        // One batch: the same group for the three.
        assert.strictEqual(new Set(again.runs.map((run) => run.group)).size, 1)
        assert.isNotNull(again.runs[0]?.group ?? null)
        yield* Fiber.join(call)
      }),
    ),
  )

  it.live("declined, Claude reads why and nothing launches", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const call = yield* Effect.forkChild(
          said(id, launchCall({ action: "probe:quick", targets: ["thing#1"], why: "Go." })),
        )
        const card = yield* cardOf(id)
        yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Decline", reason: "not now" },
        })
        const answer = yield* Fiber.join(call)
        assert.isTrue(answer.isError)
        assert.include(answer.text, LAUNCH_TEXTS.declined("not now"))
        assert.lengthOf(yield* runsOfCard(card.id), 0)
      }),
    ),
  )

  it.live("refuses to Claude, in English, an unlisted action, an unknown target and a need", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const hidden = yield* said(
          id,
          launchCall({ action: "probe:hidden", targets: ["thing#1"], why: "." }),
        )
        assert.isTrue(hidden.isError)
        assert.include(hidden.text, LAUNCH_TEXTS.unknownAction("probe:hidden"))
        const session = yield* said(id, launchCall({ action: "session:new", why: "." }))
        assert.include(session.text, LAUNCH_TEXTS.unknownAction("session:new"))
        const unknown = yield* said(
          id,
          launchCall({ action: "probe:quick", targets: ["nothing"], why: "." }),
        )
        assert.include(unknown.text, LAUNCH_TEXTS.unknownTarget("nothing"))
        // No target: the action needs one, and Claude reads which.
        const none = yield* said(id, launchCall({ action: "probe:quick", why: "." }))
        assert.isTrue(none.isError)
        assert.include(none.text, "it needs a target of kind probe.thing")
        const pending = (yield* (yield* HeldSessions).get(id)).pending
        assert.lengthOf(pending, 0)
      }),
    ),
  )

  it.live("gives every input of a session that read outside text the trust outside", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT, readOutside: true })
        const call = yield* Effect.forkChild(
          said(
            id,
            launchCall({
              action: "probe:quick",
              targets: ["thing#1"],
              inputs: { note: "from a comment" },
              why: "Go.",
            }),
          ),
        )
        const card = yield* cardOf(id)
        assert.isTrue(card.launch?.outside)
        const { runs } = yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: asWritten(card) },
        })
        yield* Fiber.join(call)
        const run = yield* first(client.WatchRun({ id: runs[0]?.id ?? "" }))
        assert.isTrue(run.readOutside)
        assert.deepStrictEqual(
          run.inputs.map((input) => input.trust),
          run.inputs.map(() => "outside"),
        )
      }),
    ),
  )

  it.live("core_stop_run stops what Claude launched, never mine nor another session's", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const launcher = yield* Launcher
        const mine: Run = yield* launcher.launch(
          yield* requestFor({ kind: "probe", name: "slow" }),
          { _tag: "Session", session: id, toolUse: null, by: "me" },
        )
        const refused = yield* said(id, `call core_stop_run ${JSON.stringify({ run: mine.id })}`)
        assert.isTrue(refused.isError)
        assert.include(refused.text, LAUNCH_TEXTS.mine(mine.id))
        const other = yield* said(id, `call core_stop_run ${JSON.stringify({ run: "run-x" })}`)
        assert.include(other.text, LAUNCH_TEXTS.notYours("run-x"))

        const call = yield* Effect.forkChild(
          said(id, launchCall({ action: "probe:slow", targets: ["thing#1"], why: "Go.", wait: 0 })),
        )
        const card = yield* cardOf(id)
        const { runs } = yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: asWritten(card) },
        })
        const launched = JSON.parse((yield* Fiber.join(call)).text)
        assert.lengthOf(launched.runs, 1)
        const stopped = yield* said(
          id,
          `call core_stop_run ${JSON.stringify({ run: runs[0]?.id ?? "" })}`,
        )
        assert.isFalse(stopped.isError, stopped.text)
        assert.strictEqual(JSON.parse(stopped.text).runs[0].status, "stopped")
      }),
    ),
  )

  it.live("a card put aside, then launched, launches once and wakes nobody", () =>
    Effect.gen(function* () {
      const root = yield* rootWithRepo
      const [id, card] = yield* daiveAt(root, (folder) =>
        Effect.gen(function* () {
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          yield* (yield* coreClient).SendToSession({
            id,
            text: launchCall({ action: "probe:quick", targets: ["thing#1"], why: "Later." }),
          })
          return [id, yield* cardOf(id)] as const
        }),
      )
      // Daive restarted: the card is put aside, kept with its draft.
      yield* daiveAt(root, () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const back = yield* (yield* HeldSessions).get(id)
          const parked = back.pending.find((one) => one.id === card.id)
          assert.isDefined(parked?.parkedAt)
          assert.isDefined(parked?.launch)
          const { runs } = yield* client.AnswerLaunch({
            session: id,
            card: card.id,
            answer: { _tag: "Launch", requests: asWritten(card) },
          })
          assert.lengthOf(runs, 1)
          const again = yield* Effect.exit(
            client.AnswerLaunch({
              session: id,
              card: card.id,
              answer: { _tag: "Launch", requests: asWritten(card) },
            }),
          )
          assert.isTrue(Exit.isFailure(again))
          assert.lengthOf(yield* runsOfCard(card.id), 1)
          // The card went, and nothing woke the session: no "continue".
          const after = yield* (yield* HeldSessions).get(id)
          assert.deepStrictEqual(after.pending, [])
          const opened = (yield* ClaudeCodeCalls).opened.filter((one) => one.sessionId === id)
          assert.lengthOf(opened, 0)
          const run = yield* first(client.WatchRun({ id: runs[0]?.id ?? "" }))
          // Its end goes to Claude by a report, not in the call.
          assert.strictEqual(run.tell, "wake")
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
