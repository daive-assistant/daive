import {
  type CatalogSnapshot,
  DEFAULT_PREFERENCES,
  type Grant,
  type InputSpec,
  isEnded,
  literal,
  ME_GRANT,
  NO_CHOICES,
  plan,
  type Run,
  type SessionSpec,
  type TargetLookup,
  UNTRUSTED_NOTICE,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Schema, Stream } from "effect"
import {
  ClaudeCodeCalls,
  coreClient,
  HeldSessions,
  pluginClient,
  TestApp,
} from "../../../src/testing/index.ts"
import { ToolMaker } from "../../fixtures/plugins/tool-maker/src/shared/plugin.ts"
import { FIXTURE_PLUGINS, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** The tool `disk` of the plugin, as the sessions see it behind `mcp__daive__`. */
const DISK = "tool_maker_disk"

/** Calls `disk` with `input`: what each test makes of it is its own. */
const calls = (name: string, input: Readonly<Record<string, unknown>>) =>
  conversation(name, {
    turns: [[step.callDaive({ _tag: "ToolRef", fullName: DISK }, input as never), step.say("Ok.")]],
  })
const CALL = calls("call", {})
const CALL_WITH = calls("call-with", { word: "hello" })
const CALL_WRONG = calls("call-wrong", { word: 3 })

const withApp = <A, E, R>(test: (folder: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-made-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      yield* (yield* coreClient).AddWorkspace({ path: "~/api" })
      return yield* test(`${root}/home/user-home/api`)
    }).pipe(
      Effect.provide(
        TestApp({
          home: `${root}/home`,
          plugins: [`${FIXTURE_PLUGINS}/tool-maker`],
          conversations: [CALL, CALL_WITH, CALL_WRONG],
        }),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const WORD: InputSpec = {
  name: "word",
  type: "string",
  label: literal("Word"),
  help: literal("The word to say."),
}
const TONE: InputSpec = {
  name: "tone",
  type: { choice: ["calm", "loud"] },
  label: literal("Tone"),
  default: "calm",
}

/** Makes the tool `disk`, which launches the action `action` of the plugin. */
const make = (
  action: string,
  more: {
    readonly inputs?: ReadonlyArray<InputSpec>
    readonly kind?: string
    readonly name?: string
    readonly description?: string
    readonly timeoutSeconds?: number
  } = {},
) =>
  Effect.flatMap(pluginClient(ToolMaker), (maker) =>
    maker.Make({
      name: more.name ?? "disk",
      description: more.description ?? "Tells the disk usage.",
      inputs: more.inputs ?? [],
      subject: { kind: more.kind ?? "made", name: action },
      ...(more.timeoutSeconds === undefined ? {} : { timeoutSeconds: more.timeoutSeconds }),
    }),
  )

/** The catalog once it offers the actions of the plugin. */
const ready = Effect.flatMap(coreClient, (client) =>
  first(client.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => one.subject.kind === "made"),
  ),
)

const opened = (folder: string, spec: Partial<SessionSpec> & { readonly grant: Grant }) =>
  Effect.gen(function* () {
    yield* ready
    const [workspace] = yield* first((yield* coreClient).WatchWorkspaces())
    return yield* (yield* HeldSessions).create({
      cwd: folder,
      ...(workspace === undefined ? {} : { workspace: workspace.id }),
      ...spec,
    })
  })

const send = (id: string, name: string) =>
  Effect.flatMap(coreClient, (client) =>
    client.SendToSession({ id, text: `/conversation ${name}` }),
  )

/** What the last call of the session `id` was answered, once `turns` of its turns ended. */
const answered = (id: string, turns = 1) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    let finished = 0
    const entries = yield* client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
      Stream.runCollect,
    )
    const last = [...entries]
      .flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
      .at(-1)
    return last === undefined ? yield* Effect.die("no tool result") : last
  })

/** As `answered`, for a call that went well: what the model read, as JSON. */
const readOf = (id: string, turns = 1) =>
  Effect.map(answered(id, turns), ({ isError, text }) => {
    assert.isFalse(isError, text)
    return JSON.parse(text)
  })

/** The run the call of the session `id` launched, once `when`. */
const launchedBy = (id: string, when: (run: Run) => boolean = () => true) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const runs = yield* first(client.WatchRuns({ limit: 50 }), (all) =>
      all.some((run) => run.launchedBy._tag === "Session" && run.launchedBy.session === id),
    )
    const run = runs.find(
      (one) => one.launchedBy._tag === "Session" && one.launchedBy.session === id,
    )
    return yield* first(client.WatchRun({ id: run?.id ?? "" }), when)
  })

/** My launch of `open`, once its session is there: a run that works until it is stopped. */
const launchOpen = Effect.gen(function* () {
  const client = yield* coreClient
  const catalog = yield* ready
  const launchable = catalog.launchables.find((one) => one.subject.name === "open")
  const workspaces = yield* first(client.WatchWorkspaces())
  if (launchable === undefined) return yield* Effect.die("no action")
  const found = yield* client.ListTargets({
    refs: workspaces.map(({ id }) => ({ kind: WORKSPACE_KIND, id })),
  })
  const planned = plan({
    launchable,
    targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
    kinds: catalog.targetKinds,
    workspaces,
    reads: {},
    choices: NO_CHOICES,
  })
  if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
  const { run } = yield* client.Launch({ request: planned.request })
  return yield* first(client.WatchRun({ id: run.id }), (it) => it.sessions.length > 0)
})

const confirmOf = (run: Run) => run.waits.find((wait) => wait._tag === "Confirm")

describe("a tool the person made", () => {
  it.live("is listed with its label, and the model sees its inputs as they are declared", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* make("say", { inputs: [WORD, TONE] })
        const listed = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
          it.tools.some((tool) => tool.name === DISK),
        )
        const info = listed.tools.find((tool) => tool.name === DISK)
        assert.deepStrictEqual(info?.label, literal("Uses disk"))

        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call-with")
        assert.deepInclude(yield* readOf(id), {
          status: "succeeded",
          outputs: { said: "hello (calm)" },
        })

        const process = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
        const given = process?.tools.find((tool) => tool.name === DISK)
        assert.strictEqual(given?.description, "Tells the disk usage.")
        const schema = Schema.toJsonSchemaDocument(given?.parameters ?? Schema.Never).schema as {
          readonly required: ReadonlyArray<string>
          readonly properties: Readonly<Record<string, { readonly description: string }>>
        }
        assert.deepStrictEqual(schema.required, ["word"])
        assert.include(schema.properties.word?.description, "The word to say.")
        assert.include(schema.properties.tone?.description, 'Default: "calm"')
      }),
    ),
  )

  it.live("is refused a name that is not one, or taken, and two inputs of one name", () =>
    withApp(() =>
      Effect.gen(function* () {
        const why = (more: Parameters<typeof make>[1]) =>
          Effect.map(Effect.flip(make("say", more)), keyOf)
        assert.strictEqual(yield* why({ name: "Disk usage" }), "core.sessions.toolNameInvalid")
        assert.strictEqual(yield* why({ name: "declared" }), "core.sessions.toolNameTaken")
        assert.strictEqual(yield* why({ inputs: [WORD, WORD] }), "core.sessions.toolInputTwice")
      }),
    ),
  )

  it.live("changes and goes with the next process of a session; the session goes on", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("say", { inputs: [WORD] })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call-with")
        yield* readOf(id)
        const given = Effect.map(ClaudeCodeCalls, ({ opened: all }) =>
          all.findLast((one) => one.sessionId === id)?.tools.find((tool) => tool.name === DISK),
        )

        yield* make("say", { inputs: [WORD], description: "Changed." })
        yield* send(id, "call-with")
        yield* readOf(id, 2)
        assert.strictEqual((yield* given)?.description, "Changed.")

        yield* (yield* pluginClient(ToolMaker)).Unmake({ name: "disk" })
        yield* send(id, "call-with")
        assert.isTrue((yield* answered(id, 3)).isError)
        assert.isUndefined(yield* given)
      }),
    ),
  )

  it.live("answers a call its inputs do not fit with why, launching nothing", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("say", { inputs: [WORD] })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call-wrong")
        assert.isTrue((yield* answered(id)).isError)
        assert.deepStrictEqual(yield* first((yield* coreClient).WatchRuns({ limit: 50 })), [])
      }),
    ),
  )
})

describe("an action a tool launches for the session that calls", () => {
  it.live("is a run from the session, by the tool, with the session's rights at most", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("say", { inputs: [WORD] })
        const { id } = yield* opened(folder, { grant: ME_GRANT, permissionMode: "plan" })
        yield* send(id, "call-with")
        const answer = yield* answered(id)
        const run = yield* launchedBy(id)
        assert.deepStrictEqual(run.launchedBy, {
          _tag: "Session",
          session: id,
          toolUse: answer.id,
          by: "claude",
          tool: "tool-maker.disk",
        })
        assert.isNull(run.parent)
        assert.strictEqual(run.grant.behind, "me")
        assert.isFalse(run.grant.gesture)
        assert.strictEqual(run.grant.maxMode, "plan")
        // The call gave its end: no letter owes it to the session, no notice tells it to me.
        assert.strictEqual(run.tell, "told")
        const [end] = yield* (yield* pluginClient(ToolMaker)).Ends()
        assert.include(end?.log, "Saying it.")
      }),
    ),
  )

  it.live("asks me before its write, on the run's card, while the call waits for it", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        // One second of its own: my answer takes longer, and does not count.
        yield* make("post", { timeoutSeconds: 1 })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call")
        const asking = yield* launchedBy(id, (run) => confirmOf(run) !== undefined)
        assert.isTrue(asking.waitingForMe)
        yield* Effect.sleep("1500 millis")
        yield* client.AnswerWait({
          run: asking.id,
          wait: confirmOf(asking)?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        assert.strictEqual((yield* readOf(id)).status, "succeeded")
        const [end] = yield* (yield* pluginClient(ToolMaker)).Ends()
        assert.include(end?.log, "Posted.")
        assert.include(end?.log, "[daive] write")
      }),
    ),
  )

  it.live("has nobody behind it in a session nobody is behind", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("say", { inputs: [WORD] })
        const { id } = yield* opened(folder, {
          grant: { ...ME_GRANT, behind: "nobody", gesture: false, maxMode: "default" },
        })
        yield* send(id, "call-with")
        yield* readOf(id)
        const run = yield* launchedBy(id)
        assert.strictEqual(run.grant.behind, "nobody")
        assert.isFalse(run.grant.gesture)
      }),
    ),
  )

  it.live("is stopped past its time, and the model reads why", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("hang", { timeoutSeconds: 1 })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call")
        const read = yield* readOf(id)
        assert.strictEqual(read.status, "stopped")
        assert.include(read.error, "1 s")
        assert.strictEqual((yield* launchedBy(id)).status, "cancelled")
      }),
    ),
  )

  it.live("is stopped with the turn that called it", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* make("hang")
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call")
        yield* launchedBy(id, (run) => run.status === "running")
        yield* client.InterruptSession({ id })
        const over = yield* launchedBy(id, (run) => isEnded(run.status))
        assert.strictEqual(over.status, "cancelled")
      }),
    ),
  )

  it.live("that read outside text marks the session, its end fenced as data", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* make("outside")
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call")
        const answer = yield* answered(id)
        assert.include(answer.text, JSON.stringify(UNTRUSTED_NOTICE).slice(1, -1))
        const sessions = yield* first(client.WatchSessions(), (all) =>
          all.some((one) => one.id === id && one.readOutside),
        )
        assert.isDefined(sessions)

        // What a session that read outside text gives a run is outside text.
        yield* make("say", { inputs: [WORD] })
        yield* send(id, "call-with")
        yield* answered(id, 2)
        const runs = yield* first(client.WatchRuns({ limit: 50 }), (all) => all.length === 2)
        const said = runs.find((run) => run.subject.name === "say")
        const run = yield* first(client.WatchRun({ id: said?.id ?? "" }))
        assert.isTrue(run.readOutside)
        assert.strictEqual(run.inputs.find((one) => one.name === "word")?.trust, "outside")
      }),
    ),
  )

  it.live("is never of a kind the plugin has no business with", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("new", { kind: "session" })
        const { id } = yield* opened(folder, { grant: ME_GRANT })
        yield* send(id, "call")
        const answer = yield* answered(id)
        assert.isTrue(answer.isError)
        assert.include(answer.text, "session")
        assert.deepStrictEqual(yield* first((yield* coreClient).WatchRuns({ limit: 50 })), [])
      }),
    ),
  )

  it.live(
    "is a step of the run its session works for: it takes that run's place, and stops with it",
    () =>
      withApp(() =>
        Effect.gen(function* () {
          const client = yield* coreClient
          // One place for every run: the run whose session waits for its tool holds it.
          yield* client.SetPreferences({
            patch: { runs: { ...DEFAULT_PREFERENCES.runs, atOnce: 1 } },
          })
          yield* make("say", { inputs: [WORD] })
          const parent = yield* launchOpen
          const id = parent.sessions[0] ?? ""
          yield* send(id, "call-with")
          assert.strictEqual((yield* readOf(id)).status, "succeeded")
          const step = yield* launchedBy(id)
          assert.strictEqual(step.parent, parent.id)
          assert.isBelow(step.grant.depth, parent.grant.depth)

          yield* make("hang")
          yield* send(id, "call")
          const all = yield* first(client.WatchRuns({ limit: 50 }), (runs) =>
            runs.some((run) => run.subject.name === "hang" && run.status === "running"),
          )
          const hanging = all.find((run) => run.subject.name === "hang")?.id ?? ""
          yield* client.StopRun({ id: parent.id })
          const over = yield* first(client.WatchRun({ id: hanging }), (run) => isEnded(run.status))
          assert.strictEqual(over.status, "cancelled")
        }),
      ),
  )

  it.live("asks me as a step too, without counting the time I take", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* make("post", { timeoutSeconds: 1 })
        const id = (yield* launchOpen).sessions[0] ?? ""
        yield* send(id, "call")
        const asking = yield* launchedBy(id, (run) => confirmOf(run) !== undefined)
        assert.isNotNull(asking.parent)
        yield* Effect.sleep("1500 millis")
        yield* client.AnswerWait({
          run: asking.id,
          wait: confirmOf(asking)?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        assert.strictEqual((yield* readOf(id)).status, "succeeded")
      }),
    ),
  )

  it.live("counts in what the session may start", () =>
    withApp((folder) =>
      Effect.gen(function* () {
        yield* make("say", { inputs: [WORD] })
        const { id } = yield* opened(folder, { grant: { ...ME_GRANT, starts: 1 } })
        yield* send(id, "call-with")
        yield* readOf(id)
        yield* send(id, "call-with")
        assert.isTrue((yield* answered(id, 2)).isError)
      }),
    ),
  )
})
