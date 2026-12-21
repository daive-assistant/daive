import {
  type ActionDef,
  type CatalogSnapshot,
  type Grant,
  hereOf,
  LaunchMessages,
  type LaunchRequest,
  lettersOf,
  literal,
  ME_GRANT,
  NO_CHOICES,
  type PermissionRequest,
  plan,
  type Run,
  runReportOf,
  type SessionEntry,
  type SessionSpec,
  type Subject,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  UNTRUSTED_NOTICE,
  type Value,
  type Workspace,
} from "@daive/sdk/contracts"
import { conversation, coreTools, step } from "@daive/sdk/sandbox"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Cause, Effect, Exit, Fiber, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { RUNS_AT_MOST } from "../../../src/server/runs/domain/sessionRuns.ts"
import { LAUNCH_TEXTS, Launcher } from "../../../src/server/runs/index.ts"
import { SessionInbox } from "../../../src/server/sessions/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HeldSessions,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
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
  turns: [[step.callDaive(coreTools.findActions, {}), step.say("Found.")]],
})
const FIND_SLOW = conversation("find-slow", {
  turns: [[step.callDaive(coreTools.findActions, { query: "SLOW" }), step.say(".")]],
})
const RUNS_NOW = conversation("runs-now", {
  turns: [[step.callDaive(core<{ wait?: number }>("runs"), {}), step.say("Read.")]],
})
const RUNS_WAIT = conversation("runs-wait", {
  turns: [[step.callDaive(core<{ wait?: number }>("runs"), { wait: 20 }), step.say("Read.")]],
})
/** The cue `runs-later` waits for before it reads the runs: the test gives it once they ended. */
const RUNS_ENDED = "runs-ended"
/** Reads the runs once the test says they ended (`RUNS_ENDED`). */
const RUNS_LATER = conversation("runs-later", {
  turns: [
    [
      step.waitCue({ name: RUNS_ENDED }),
      step.callDaive(core<{ wait?: number }>("runs"), { wait: 30 }),
      step.say("Read."),
    ],
  ],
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
        conversations: [FIND, FIND_SLOW, RUNS_NOW, RUNS_WAIT, RUNS_LATER, RUNS_OTHER],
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
          conversations: [FIND, FIND_SLOW, RUNS_NOW, RUNS_WAIT, RUNS_LATER, RUNS_OTHER],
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

  it.live("gives what came of a run that read text written by others fenced as data", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const [run] = yield* (yield* Launcher).launchAll(
          [{ ...(yield* requestFor({ kind: "probe", name: "slow" })), session: id }],
          { _tag: "Session", session: id, toolUse: null, by: "me" },
          { tell: null, outside: true, grant: ME_GRANT },
        )
        if (run === undefined) return assert.fail("No run.")
        assert.isTrue(run.readOutside)
        const read = JSON.parse((yield* answerOf(id, "runs-now")).text)
        const [given] = read.runs
        assert.strictEqual(given.run, run.id)
        assert.strictEqual(given.action, "probe:slow")
        assert.strictEqual(given.page, `/runs/${run.id}`)
        assert.isUndefined(given.target)
        assert.include(given.data, UNTRUSTED_NOTICE)
        assert.include(given.data, "thing#1")
        // The session read it: it is marked as having read text written by others.
        assert.isTrue((yield* (yield* HeldSessions).get(id)).readOutside)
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

/**
 * The request the card would send for `subject` on `ref` with `inputs`, as I corrected it, planned
 * in the place of the session `session` as the server plans it.
 */
const requestOn = (
  subject: Subject,
  ref: TargetRef,
  inputs: Readonly<Record<string, Value>>,
  session: string,
) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [ref] })
    const workspaces: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces())
    const here = hereOf(yield* (yield* HeldSessions).get(session))
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { inputs, workspace: null },
      ...(here === undefined ? {} : { here }),
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return { ...planned.request, session } satisfies LaunchRequest
  })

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
        const failure = Exit.isFailure(refused) ? Cause.squash(refused.cause) : null
        assert.deepInclude(
          (failure as { readonly needs?: ReadonlyArray<unknown> } | null)?.needs ?? [],
          { _tag: "Changed" },
        )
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

  it.live(
    "refuses a launch from a session nobody is behind, or a dry run's, and makes no run",
    () =>
      withApp((folder) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const launcher = yield* Launcher
          for (const grant of [
            { ...ME_GRANT, behind: "nobody", maxMode: "default", gesture: false },
            { ...ME_GRANT, shadow: true },
          ] satisfies ReadonlyArray<Grant>) {
            const { id } = yield* opened(folder, { grant })
            const request = {
              ...(yield* requestFor({ kind: "probe", name: "quick" })),
              session: id,
            }
            const refused = yield* Effect.flip(
              launcher.launchAll(
                [request],
                { _tag: "Session", session: id, toolUse: "t-1", by: "claude" },
                { tell: "wake", outside: false, grant },
              ),
            )
            assert.strictEqual(refused._tag, "LaunchRefused")
            assert.deepStrictEqual(refused.message, LaunchMessages.text("nobodyBehind"))
          }
          assert.lengthOf(yield* first(client.WatchRuns({ limit: 100 })), 0)
        }),
      ),
  )

  it.live("from a session in plan, what Claude launches opens its sessions in plan at most", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        // `opener:open` opens one session asking for the mode that does the most without me.
        yield* (yield* Catalog).registerActionKind("probe", {
          kind: "opener",
          label: literal("Opener"),
          definitions: Stream.concat(
            Stream.make([definition("open", "Opens a session.")]),
            Stream.never,
          ),
          start: (scope) =>
            Effect.asVoid(Effect.orDie(scope.openSession({ permissionMode: "auto" }))),
        })
        const { id } = yield* opened(folder, { grant: ME_GRANT, permissionMode: "plan" })
        const call = yield* Effect.forkChild(
          said(id, launchCall({ action: "opener:open", targets: ["thing#1"], why: "Open." })),
        )
        const card = yield* cardOf(id)
        const { runs } = yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: asWritten(card) },
        })
        const done = yield* first(
          client.WatchRun({ id: runs[0]?.id ?? "" }),
          (run: Run) => run.status === "succeeded" || run.status === "failed",
        )
        assert.strictEqual(done.status, "succeeded")
        assert.strictEqual(done.grant.maxMode, "plan")
        const [opens] = done.sessions
        if (opens === undefined) return yield* Effect.die("no session")
        assert.strictEqual((yield* (yield* HeldSessions).get(opens)).permissionMode, "plan")
        yield* Fiber.join(call)
      }),
    ),
  )

  it.live("launches what I corrected, and Claude reads what I changed and why", () =>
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
        // Another thing, another note: as the card plans them once I changed them.
        const corrected = yield* requestOn(
          { kind: "probe", name: "quick" },
          { kind: "probe.thing", id: "2" },
          { note: "bye" },
          id,
        )
        const { runs } = yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: [corrected], note: "thing#1 is the old one" },
        })
        assert.lengthOf(runs, 1)
        const answer = yield* Fiber.join(call)
        assert.isFalse(answer.isError, answer.text)
        const read = JSON.parse(answer.text)
        assert.deepStrictEqual(read.changed, [
          { what: "note", from: "hi", to: "bye" },
          { what: "targets", from: ["thing#1"], to: ["thing#2"] },
        ])
        assert.strictEqual(read.note, "thing#1 is the old one")
        const run = yield* first(client.WatchRun({ id: runs[0]?.id ?? "" }))
        assert.deepStrictEqual(
          Object.values(run.targets)
            .flat()
            .map((one) => one.id),
          ["2"],
        )
      }),
    ),
  )

  it.live("asks me on the card what the draft misses, instead of refusing it to Claude", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        // An action whose input nobody gave: the card makes it a field.
        const catalog = yield* Catalog
        yield* catalog.registerActionKind("probe", {
          kind: "asker",
          label: literal("Asker"),
          definitions: Stream.concat(
            Stream.make([
              {
                ...definition("ask", "Needs who."),
                inputs: [{ name: "who", type: "string", label: literal("Who"), required: true }],
              } satisfies ActionDef,
            ]),
            Stream.never,
          ),
          start: () => Effect.void,
        })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const call = yield* Effect.forkChild(
          said(
            id,
            launchCall({ action: "asker:ask", targets: ["thing#1"], why: "Ask.", wait: 10 }),
          ),
        )
        const card = yield* cardOf(id)
        // Nothing planned yet: the card plans it once I filled it.
        assert.lengthOf(card.launch?.planned ?? [], 0)
        assert.deepStrictEqual(
          card.launch?.asked.targets.map((one) => one.label),
          ["thing#1"],
        )
        const filled = yield* requestOn({ kind: "asker", name: "ask" }, THING, { who: "lea" }, id)
        yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: [filled] },
        })
        const read = JSON.parse((yield* Fiber.join(call)).text)
        // The session's own workspace is not a change of mine.
        assert.deepStrictEqual(read.changed, [{ what: "who", from: null, to: "lea" }])
        assert.strictEqual(read.runs[0].status, "succeeded")
      }),
    ),
  )

  it.live(
    "runs an action on a workspace in the session's, and asks me one from a session in none",
    () =>
      withApp((folder) =>
        Effect.gen(function* () {
          const catalog = yield* Catalog
          yield* catalog.registerActionKind("probe", {
            kind: "local",
            label: literal("Local"),
            definitions: Stream.concat(
              Stream.make([
                {
                  ...definition("tidy", "Tidies a folder."),
                  bindings: [{ kind: "workspace" }],
                } satisfies ActionDef,
              ]),
              Stream.never,
            ),
            start: () => Effect.void,
          })
          const workspaces: ReadonlyArray<Workspace> = yield* first(
            (yield* coreClient).WatchWorkspaces(),
          )
          const api = workspaces.find((one) => one.name === "api")?.id ?? ""
          const { id } = yield* opened(folder, { grant: ME_GRANT, workspace: api })
          const call = yield* Effect.forkChild(
            said(id, launchCall({ action: "local:tidy", why: "Tidy it.", wait: 0 })),
          )
          const card = yield* cardOf(id)
          assert.deepStrictEqual(
            card.launch?.asked.targets.map((one) => [one.kind, one.id, one.label]),
            [["workspace", api, "api"]],
          )
          assert.lengthOf(card.launch?.planned ?? [], 1)
          yield* (yield* coreClient).AnswerLaunch({
            session: id,
            card: card.id,
            answer: { _tag: "Decline", reason: "" },
          })
          yield* Fiber.join(call)

          // A session in no workspace: the card asks me which, Claude is not refused.
          const fs = yield* FileSystem.FileSystem
          const elsewhere = `${folder}/../elsewhere`
          yield* fs.makeDirectory(elsewhere, { recursive: true })
          const away = yield* opened(elsewhere, { grant: ME_GRANT })
          assert.isNull((yield* (yield* HeldSessions).get(away.id)).workspace)
          const asked = yield* Effect.forkChild(
            said(away.id, launchCall({ action: "local:tidy", why: "Tidy it.", wait: 0 })),
          )
          const pick = yield* cardOf(away.id)
          assert.lengthOf(pick.launch?.asked.targets ?? [], 0)
          assert.lengthOf(pick.launch?.planned ?? [], 0)
          yield* (yield* coreClient).AnswerLaunch({
            session: away.id,
            card: pick.id,
            answer: { _tag: "Decline", reason: "" },
          })
          yield* Fiber.join(asked)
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

  it.live(
    "never finds nor launches a kind whose definitions work as subagents, in any session",
    () =>
      withApp((folder) =>
        Effect.gen(function* () {
          const catalog = yield* Catalog
          yield* catalog.registerActionKind("probe", {
            kind: "probe_agent",
            label: literal("Probe agent"),
            definitions: Stream.concat(
              Stream.make([definition("rebase", "Rebases the thing.")]),
              Stream.never,
            ),
            subagent: {
              look: (def) => Effect.succeed({ label: def.name, description: "Rebases." }),
              brief: () => Effect.succeed("Rebase it."),
            },
            start: () => Effect.void,
          })
          yield* requestFor({ kind: "probe_agent", name: "rebase" })
          const kinds = (yield* first((yield* coreClient).WatchCatalog())).actionKinds
          assert.isTrue(kinds.find((one) => one.kind === "probe_agent")?.subagents)
          assert.isUndefined(kinds.find((one) => one.kind === "probe")?.subagents)
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          const found = JSON.parse((yield* answerOf(id, "find")).text)
          assert.deepStrictEqual(
            found.actions.map((one: { action: string }) => one.action),
            ["probe:quick", "probe:slow"],
          )
          const other = (yield* opened(folder, { grant: ME_GRANT })).id
          const launched = yield* said(
            other,
            launchCall({ action: "probe_agent:rebase", targets: ["thing#1"], why: "." }),
          )
          assert.isTrue(launched.isError)
          assert.include(launched.text, LAUNCH_TEXTS.unknownAction("probe_agent:rebase"))
          assert.lengthOf((yield* (yield* HeldSessions).get(other)).pending, 0)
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

  it.live("a call made again after its card was put aside is a new card, never a launch", () =>
    Effect.gen(function* () {
      const root = yield* rootWithRepo
      const asked = { action: "probe:quick", targets: ["thing#1"], why: "Later." }
      const [id, card] = yield* daiveAt(root, (folder) =>
        Effect.gen(function* () {
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          // A call before: the card's id is not the one the next process gives its first call.
          yield* said(id, "call core_runs {}")
          yield* (yield* coreClient).SendToSession({ id, text: launchCall(asked) })
          return [id, yield* cardOf(id)] as const
        }),
      )
      yield* daiveAt(root, () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const held = yield* HeldSessions
          // Claude asks again, the same: a card of its own, the one put aside staying as it was.
          yield* client.SendToSession({ id, text: launchCall(asked) })
          const both = yield* first(held.changes, (all) =>
            all.some(
              (one) =>
                one.id === id &&
                one.pending.some((it) => it.launch !== undefined && it.id !== card.id),
            ),
          )
          const pending = both.find((one) => one.id === id)?.pending ?? []
          const fresh = pending.find((it) => it.launch !== undefined && it.id !== card.id)
          if (fresh === undefined) return yield* Effect.die("no new card")
          assert.isDefined(pending.find((it) => it.id === card.id)?.parkedAt)
          assert.isUndefined(fresh.parkedAt)
          assert.lengthOf(yield* runsOfCard(fresh.id), 0)

          // My yes to the one put aside launches under its own id, and answers no call.
          const put = yield* client.AnswerLaunch({
            session: id,
            card: card.id,
            answer: { _tag: "Launch", requests: asWritten(card) },
          })
          assert.lengthOf(put.runs, 1)
          assert.lengthOf(yield* runsOfCard(fresh.id), 0)

          // My yes to the new one gives Claude's call what it launched.
          const now = yield* client.AnswerLaunch({
            session: id,
            card: fresh.id,
            answer: { _tag: "Launch", requests: asWritten(fresh) },
          })
          assert.lengthOf(now.runs, 1)
          // The answer of the call made again (the scripted ids start again in a new process).
          const isAnswer = ({ event }: SessionEntry) =>
            event._tag === "ToolResult" && event.id === fresh.id && event.text.includes('"changed"')
          const entries = yield* entriesUntil(id, (seen) => seen.some(isAnswer))
          const found = entries.find(isAnswer)?.event
          const result = found?._tag === "ToolResult" ? found : undefined
          assert.isFalse(result?.isError, result?.text)
          assert.strictEqual(JSON.parse(result?.text ?? "{}").runs[0].run, now.runs[0]?.id)
          assert.lengthOf(yield* runsOfCard(card.id), 1)
          assert.lengthOf(yield* runsOfCard(fresh.id), 1)
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("a card that came back with its runs already launched launches nothing again", () =>
    Effect.gen(function* () {
      const root = yield* rootWithRepo
      const [id, card, launched] = yield* daiveAt(root, (folder) =>
        Effect.gen(function* () {
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          yield* (yield* coreClient).SendToSession({
            id,
            text: launchCall({ action: "probe:quick", targets: ["thing#1"], why: "Go." }),
          })
          const card = yield* cardOf(id)
          // My yes launched, and Daive stopped before the card heard of it.
          const [run] = yield* (yield* Launcher).launchAll(
            asWritten(card),
            { _tag: "Session", session: id, toolUse: card.id, by: "claude" },
            { tell: "wake", outside: false, grant: ME_GRANT },
          )
          return [id, card, run?.id ?? ""] as const
        }),
      )
      yield* daiveAt(root, () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const back = yield* (yield* HeldSessions).get(id)
          assert.isDefined(back.pending.find((one) => one.id === card.id)?.parkedAt)
          const { runs } = yield* client.AnswerLaunch({
            session: id,
            card: card.id,
            answer: { _tag: "Launch", requests: asWritten(card) },
          })
          assert.deepStrictEqual(
            runs.map((run) => run.id),
            [launched],
          )
          assert.lengthOf(yield* runsOfCard(card.id), 1)
          assert.deepStrictEqual((yield* (yield* HeldSessions).get(id)).pending, [])
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("a run the paused queue holds answers the call at once, saying why", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const preferences = yield* Preferences
        yield* preferences.set({ runs: { paused: true } })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        const call = yield* Effect.forkChild(
          said(
            id,
            launchCall({ action: "probe:quick", targets: ["thing#1"], why: "Go.", wait: 60 }),
          ),
        )
        const card = yield* cardOf(id)
        const started = Date.now()
        yield* client.AnswerLaunch({
          session: id,
          card: card.id,
          answer: { _tag: "Launch", requests: asWritten(card) },
        })
        const read = JSON.parse((yield* Fiber.join(call)).text)
        assert.isBelow(Date.now() - started, 20_000)
        assert.strictEqual(read.runs[0].status, "queued")
        assert.strictEqual(read.runs[0].why, "the person paused the queue")
        assert.strictEqual(read.next, LAUNCH_TEXTS.held("the person paused the queue"))
        yield* preferences.set({ runs: { paused: false } })
      }),
    ),
  )
})

/** The entries of the session `id`, from its start, until `done` holds of those seen. */
const entriesUntil = (id: string, done: (seen: ReadonlyArray<SessionEntry>) => boolean) =>
  Effect.gen(function* () {
    const seen: Array<SessionEntry> = []
    yield* (yield* coreClient).WatchSession({ id }).pipe(
      Stream.takeUntil((entry) => {
        seen.push(entry)
        return done(seen)
      }),
      Stream.runDrain,
    )
    return seen
  })

/** The messages Claude got in `entries`. */
const messagesOf = (entries: ReadonlyArray<SessionEntry>) =>
  entries.flatMap(({ event }) => (event._tag === "UserMessage" ? [event.text] : []))

/** Whether `entries` hold `count` ends of turns. */
const turnsEnded = (count: number) => (entries: ReadonlyArray<SessionEntry>) =>
  entries.filter(({ event }) => event._tag === "TurnFinished").length >= count

/** Whether `entries` hold a message `which` takes, and the end of a turn after it. */
const answered =
  (which: (text: string) => boolean) =>
  (entries: ReadonlyArray<SessionEntry>): boolean => {
    const at = entries.findLastIndex(
      ({ event }) => event._tag === "UserMessage" && which(event.text),
    )
    return at >= 0 && entries.slice(at).some(({ event }) => event._tag === "TurnFinished")
  }

/** Sends `text` to the session `id`, then waits for its `turn`th turn to end; what Claude got. */
const sendAndWait = (id: string, text: string, turn: number) =>
  Effect.gen(function* () {
    yield* (yield* coreClient).SendToSession({ id, text })
    return messagesOf(yield* entriesUntil(id, turnsEnded(turn)))
  })

/** Launches `name` on the thing from the session `id`, owing it `tell`, as `by`. */
const launchFrom = (id: string, name: string, tell: "wake" | "next", by: "me" | "claude") =>
  Effect.gen(function* () {
    const request = { ...(yield* requestFor({ kind: "probe", name })), session: id }
    const [run] = yield* (yield* Launcher).launchAll(
      [request],
      { _tag: "Session", session: id, toolUse: null, by },
      { tell, outside: false, grant: ME_GRANT },
    )
    return run === undefined ? yield* Effect.die("nothing launched") : run
  })

/** The run `id` once it ended. */
const endedRun = (id: string) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), (run: Run) => run.status === "succeeded"),
  )

describe("The end comes back to Claude", () => {
  it.live("a slow end wakes Claude once, in a turn of its own, and is told", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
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
        assert.notStrictEqual(launched.runs[0].status, "succeeded")
        const run = runs[0]?.id ?? ""
        // The letter leaves alone, and Claude answers it.
        const entries = yield* entriesUntil(id, turnsEnded(2))
        const letters = messagesOf(entries).filter((text) => runReportOf(text) !== null)
        assert.lengthOf(letters, 1)
        assert.deepStrictEqual(runReportOf(letters[0] ?? "")?.report.runs, [
          { id: run, label: "slow" },
        ])
        assert.strictEqual(runReportOf(letters[0] ?? "")?.rest, "")
        assert.include(letters[0], 'status="succeeded"')
        yield* first(client.WatchRun({ id: run }), (one: Run) => one.tell === "told")
        assert.strictEqual((yield* (yield* HeldSessions).get(id)).wakesInARow, 1)
        // Once: my next message goes alone, and no other letter came.
        yield* Effect.sleep("3 seconds")
        const all = yield* sendAndWait(id, "bye", 3)
        assert.lengthOf(
          all.filter((text) => runReportOf(text) !== null),
          1,
        )
        assert.strictEqual(all.at(-1), "bye")
      }),
    ),
  )

  it.live("an end owed with my next message waits for it, glued before my text, and tells me", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* sendAndWait(id, "hi", 1)
        // My launch from the composer: `Launch` with `tell`, from the session, by me, no card.
        const request = { ...(yield* requestFor({ kind: "probe", name: "quick" })), session: id }
        const { run } = yield* client.Launch({ request, tell: "next" })
        assert.deepStrictEqual(run.launchedBy, {
          _tag: "Session",
          session: id,
          toolUse: null,
          by: "me",
        })
        assert.strictEqual(run.tell, "next")
        assert.isNull(run.parent)
        // Owed to no session: refused, nothing launched.
        const { session: _, ...nowhere } = request
        assert.isTrue(
          Exit.isFailure(yield* Effect.exit(client.Launch({ request: nowhere, tell: "wake" }))),
        )
        yield* endedRun(run.id)
        const notices = yield* first(client.WatchNotifications(), (all) =>
          all.some((one) => one.key === `run:${run.id}`),
        )
        const notice = notices.find((one) => one.key === `run:${run.id}`)
        assert.strictEqual(notice?.kind, "run.succeeded")
        assert.strictEqual(notice?.href, `/sessions/${id}?run=${run.id}`)
        // Nothing started a turn by itself.
        assert.deepStrictEqual(messagesOf(yield* entriesUntil(id, turnsEnded(1))), ["hi"])
        const sent = yield* sendAndWait(id, "and now?", 2)
        const read = lettersOf(sent.at(-1) ?? "")
        assert.deepStrictEqual(
          read?.letters.map((letter) => letter.from),
          ["runs"],
        )
        assert.strictEqual(read?.rest, "and now?")
        assert.deepStrictEqual(runReportOf(sent.at(-1) ?? "")?.report.runs, [
          { id: run.id, label: "quick" },
        ])
        yield* first(client.WatchRun({ id: run.id }), (one: Run) => one.tell === "told")
      }),
    ),
  )

  it.live(
    "core_runs tells the ends it gives, and those past its last go with my next message",
    () =>
      withApp((folder) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          // The turn reads the runs once they all ended: it waits for the cue until then.
          const hub = yield* Scripted
          yield* client.SendToSession({ id, text: "/conversation runs-later" })
          while (!hub.waitedFor.includes(RUNS_ENDED)) yield* Effect.sleep("5 millis")
          const request = { ...(yield* requestFor({ kind: "probe", name: "quick" })), session: id }
          const launched: Array<Run> = []
          for (let i = 0; i < RUNS_AT_MOST + 2; i++) {
            const [run] = yield* (yield* Launcher).launchAll(
              [request],
              { _tag: "Session", session: id, toolUse: null, by: "me" },
              { tell: "next", outside: false, grant: ME_GRANT },
            )
            if (run !== undefined) launched.push(run)
          }
          assert.lengthOf(launched, RUNS_AT_MOST + 2)
          for (const run of launched) yield* endedRun(run.id)
          yield* hub.happen(RUNS_ENDED)
          const results = (yield* entriesUntil(id, turnsEnded(1))).flatMap(({ event }) =>
            event._tag === "ToolResult" ? [event.text] : [],
          )
          const read = JSON.parse(results.at(-1) ?? "{}")
          const given: ReadonlyArray<string> = read.runs.map((one: { run: string }) => one.run)
          assert.lengthOf(given, RUNS_AT_MOST)
          assert.isTrue(read.runs.every((one: { status: string }) => one.status === "succeeded"))
          const rest = launched.map((run) => run.id).filter((run) => !given.includes(run))
          assert.lengthOf(rest, 2)
          // Only the ends Claude read are told; those past its last are still owed.
          const all = yield* first(client.WatchRuns({ limit: 100 }))
          for (const run of all.filter((one) => launched.some((it) => it.id === one.id))) {
            assert.strictEqual(run.tell, given.includes(run.id) ? "told" : "next", run.id)
          }
          // They go with my next message, and only they.
          yield* Effect.sleep("3 seconds")
          // The conversation plays its turn again: it reads the runs at once this time.
          yield* Effect.forkChild(
            Effect.gen(function* () {
              while (!hub.waitedFor.includes(RUNS_ENDED)) yield* Effect.sleep("5 millis")
              yield* hub.happen(RUNS_ENDED)
            }),
          )
          const sent = yield* sendAndWait(id, "and now?", 2)
          assert.strictEqual(lettersOf(sent.at(-1) ?? "")?.rest, "and now?")
          assert.sameMembers(
            runReportOf(sent.at(-1) ?? "")?.report.runs.map((run) => run.id) ?? [],
            rest,
          )
          for (const run of rest) {
            yield* first(client.WatchRun({ id: run }), (one: Run) => one.tell === "told")
          }
        }),
      ),
  )

  it.live("a stopped session is not woken: its end goes with my next message", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* client.SendToSession({ id, text: "hang" })
        yield* first(
          (yield* HeldSessions).changes,
          (all) => all.find((one) => one.id === id)?.status === "running",
        )
        yield* client.InterruptSession({ id })
        yield* entriesUntil(id, turnsEnded(1))
        const run = yield* launchFrom(id, "quick", "wake", "claude")
        yield* endedRun(run.id)
        yield* first(client.WatchNotifications(), (all) =>
          all.some((one) => one.key === `run:${run.id}`),
        )
        assert.deepStrictEqual(messagesOf(yield* entriesUntil(id, turnsEnded(1))), ["hang"])
        const sent = yield* sendAndWait(id, "go on", 2)
        assert.strictEqual(lettersOf(sent.at(-1) ?? "")?.rest, "go on")
      }),
    ),
  )

  it.live("the pause of the automations holds a letter alone, never my message", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const preferences = yield* Preferences
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* sendAndWait(id, "hi", 1)
        yield* preferences.set({ automations: { paused: true } })
        const run = yield* launchFrom(id, "quick", "wake", "claude")
        yield* endedRun(run.id)
        yield* Effect.sleep("3 seconds")
        assert.deepStrictEqual(messagesOf(yield* entriesUntil(id, turnsEnded(1))), ["hi"])
        const sent = yield* sendAndWait(id, "still there?", 2)
        assert.strictEqual(lettersOf(sent.at(-1) ?? "")?.rest, "still there?")
        yield* preferences.set({ automations: { paused: false } })
      }),
    ),
  )

  it.live("the letters of a session leave together, one per sender, alone if one is", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const inbox = yield* SessionInbox
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* sendAndWait(id, "hi", 1)
        const left: Array<string> = []
        yield* Effect.forkChild(
          inbox.sent.pipe(Stream.runForEach(({ key }) => Effect.sync(() => left.push(key)))),
        )
        const events = (what: string) =>
          `<daive-events version="1">\n${what}\n</daive-events>\nAn event you listen to happened.`
        yield* inbox.post(id, {
          key: `events:${id}`,
          text: events("first"),
          outside: false,
          alone: false,
        })
        yield* inbox.post(id, {
          key: `events:${id}`,
          text: events("second"),
          outside: true,
          alone: false,
        })
        const runs = '<daive-runs version="1">\n</daive-runs>\nA run ended.'
        // Posting the runs' letter alone leaves the events' one as it is: both go, in one turn.
        yield* inbox.post(id, { key: "runs:run-1", text: runs, outside: false, alone: true })
        const sent = messagesOf(yield* entriesUntil(id, turnsEnded(2)))
        assert.lengthOf(sent, 2)
        const read = lettersOf(sent[1] ?? "")
        assert.deepStrictEqual(
          read?.letters.map((letter) => letter.text),
          [runs, events("second")],
        )
        assert.strictEqual(read?.rest, "")
        assert.isTrue((yield* (yield* HeldSessions).get(id)).readOutside)
        yield* Effect.sleep("100 millis")
        assert.sameMembers(left, ["runs:run-1", `events:${id}`])
      }),
    ),
  )

  it.live("what is owed survives a restart", () =>
    Effect.gen(function* () {
      const root = yield* rootWithRepo
      const [id, run] = yield* daiveAt(root, (folder) =>
        Effect.gen(function* () {
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          yield* sendAndWait(id, "hi", 1)
          const run = yield* launchFrom(id, "quick", "next", "me")
          yield* endedRun(run.id)
          return [id, run] as const
        }),
      )
      yield* daiveAt(root, () =>
        Effect.gen(function* () {
          // The letter is posted again once the runs settled, and goes with my message.
          yield* Effect.sleep("2500 millis")
          yield* (yield* coreClient).SendToSession({ id, text: "back" })
          const sent = messagesOf(
            yield* entriesUntil(id, (seen) =>
              messagesOf(seen).some((text) => text.endsWith("back")),
            ),
          )
          assert.strictEqual(lettersOf(sent.at(-1) ?? "")?.rest, "back")
          assert.deepStrictEqual(runReportOf(sent.at(-1) ?? "")?.report.runs, [
            { id: run.id, label: "quick" },
          ])
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("Claude resumes alone once, and only once, after a restart", () =>
    Effect.gen(function* () {
      const root = yield* rootWithRepo
      const [id, run] = yield* daiveAt(root, (folder) =>
        Effect.gen(function* () {
          const { id } = yield* opened(folder, { grant: ME_GRANT })
          yield* sendAndWait(id, "hi", 1)
          // The pause holds the letter alone: Daive stops before it left.
          yield* (yield* Preferences).set({ automations: { paused: true } })
          const run = yield* launchFrom(id, "quick", "wake", "claude")
          yield* endedRun(run.id)
          yield* Effect.sleep("2500 millis")
          assert.deepStrictEqual(messagesOf(yield* entriesUntil(id, turnsEnded(1))), ["hi"])
          return [id, run] as const
        }),
      )
      yield* daiveAt(root, () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* (yield* Preferences).set({ automations: { paused: false } })
          const letter = (text: string) => runReportOf(text) !== null
          yield* entriesUntil(id, answered(letter))
          yield* first(client.WatchRun({ id: run.id }), (one: Run) => one.tell === "told")
          // Once: nothing else wakes it, and my next message goes alone.
          yield* Effect.sleep("3 seconds")
          yield* client.SendToSession({ id, text: "thanks" })
          const all = messagesOf(
            yield* entriesUntil(
              id,
              answered((text) => text === "thanks"),
            ),
          )
          assert.deepStrictEqual(
            all.filter(letter).map((text) => runReportOf(text)?.report.runs),
            [[{ id: run.id, label: "quick" }]],
          )
          assert.strictEqual(all.at(-1), "thanks")
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
