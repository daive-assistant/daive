import {
  Allow,
  Answer,
  Deny,
  literal,
  type PermissionDecision,
  type PermissionRequest,
  pluginMessageOf,
} from "@daive/sdk/contracts"
import { toolOf } from "@daive/sdk/plugin"
import { conversation, type ScriptedConversation, type Step, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Cause, Effect, Fiber, FileSystem, Layer, Queue, Schema, Scope, Stream } from "effect"
import { Home } from "../../../../src/server/platform/index.ts"
import {
  type AskPlace,
  type AskSpec,
  callInputIn,
  commandConversationOf,
  conversationCommandOf,
  type EngineHost,
  firstMessageConversationOf,
  openedConversationOf,
  type Played,
  playTurn,
  redirectReasonOf,
  stepsOf,
  withAnswers,
} from "../../../../src/server/sessions/adapters/scripted/engine.ts"
import { LiveTasks } from "../../../../src/server/sessions/adapters/scripted/tasks.ts"
import {
  ClaudeCode,
  type ConversationEvent,
  type ConversationRequest,
  ScriptedClaudeCode,
  ScriptedHub,
} from "../../../../src/server/sessions/index.ts"
import { GitFailed, GitRunner } from "../../../../src/server/workspaces/index.ts"

/** The tool `greet` of the hello plugin, which this host answers by name. */
const HELLO_GREET = toolOf("hello", "greet")

/** A host that records what is played and asked, and answers asks from `decisions`. */
const recording = (options: { readonly decisions?: ReadonlyArray<PermissionDecision> } = {}) => {
  const played: Array<Played> = []
  const asked: Array<{ readonly ask: AskSpec; readonly place: AskPlace }> = []
  const calls: Array<string> = []
  const decisions = [...(options.decisions ?? [])]
  let ids = 0
  let taskIds = 0
  const host: EngineHost = {
    pause: Effect.void,
    draftPause: null,
    emit: (one) => Effect.sync(() => void played.push(one)),
    ask: (ask, place) =>
      Effect.sync(() => {
        asked.push({ ask, place })
        return decisions.shift() ?? new Allow()
      }),
    // No gate: a call of `Agent` runs as Claude wrote it.
    gateAgent: (call) => Effect.succeed({ _tag: "Run", input: call.input }),
    callDaive: (tool, input) =>
      Effect.sync(() => {
        calls.push(`daive ${tool} ${JSON.stringify(input)}`)
        return { isError: false, text: `called ${tool}` }
      }),
    writeFile: (path, content) =>
      Effect.sync(() => {
        calls.push(`write ${path} ${content}`)
        return { isError: false, text: `wrote ${path}` }
      }),
    editFile: (edit) =>
      Effect.sync(() => {
        calls.push(`edit ${edit.file} ${edit.old} ${edit.new}`)
        return { isError: false, text: `edited ${edit.file}` }
      }),
    git: (args) =>
      Effect.sync(() => {
        calls.push(`git ${args.join(" ")}`)
        return { isError: false, text: "ok" }
      }),
    waitCue: (cue) => Effect.sync(() => void calls.push(`wait ${cue}`)),
    tasks: new LiveTasks({
      scope: Scope.makeUnsafe(),
      tell: (event) => Effect.sync(() => void played.push(event)),
      nextId: () => `task-${++taskIds}`,
    }),
    wake: (then) => Effect.sync(() => void calls.push(`wake with ${then.length} steps`)),
    thread: (task, event) => Effect.sync(() => void calls.push(`thread ${task} ${event._tag}`)),
    output: (task, text) => Effect.sync(() => void calls.push(`output ${task} ${text}`)),
    toolId: Effect.sync(() => `t${++ids}`),
    askId: (cursor) => Effect.succeed(`a${cursor.join(".")}`),
  }
  return { host, played, asked, calls }
}

/** What was played of the conversation, one line each: what Claude Code tells of its tasks aside. */
const lines = (played: ReadonlyArray<Played>) =>
  played
    .flatMap((one) =>
      one._tag === "Say" ||
      one._tag === "Think" ||
      one._tag === "Draft" ||
      one._tag === "Result" ||
      one._tag === "ToolUse" ||
      one._tag === "ToolResult"
        ? [one]
        : [],
    )
    .map((one) =>
      one._tag === "ToolUse"
        ? `ToolUse ${one.id} ${one.tool} ${JSON.stringify(one.input)}`
        : one._tag === "ToolResult"
          ? `ToolResult ${one.id}${one.isError ? " error" : ""}: ${one.text}`
          : one._tag === "Result"
            ? `Result: ${JSON.stringify(one.value)}`
            : `${one._tag}: ${one.text}`,
    )

/** What was said, without the tools called. */
const said = (played: ReadonlyArray<Played>) =>
  lines(played).filter((line) => !line.startsWith("Tool"))

describe("the scripted engine", () => {
  it("fills in the answers", () => {
    assert.strictEqual(withAnswers("Hello {answers}", "Ada"), "Hello Ada")
    assert.strictEqual(withAnswers("Hello {answers}"), "Hello ")
    assert.strictEqual(withAnswers("Same", "Ada"), "Same")
  })

  it("fills in the answers in what a step gives a tool of Daive, and nothing else", () => {
    assert.deepStrictEqual(
      callInputIn(
        { kind: "{other}", changes: [{ name: "View of {answers}", size: 2, on: true }] },
        "Bob",
      ),
      { kind: "{other}", changes: [{ name: "View of Bob", size: 2, on: true }] },
    )
    assert.deepStrictEqual(callInputIn(["{answers}", null], null), ["", null])
    // An object of two texts is an object like any other.
    assert.deepStrictEqual(callInputIn({ a: "x", b: "{answers}" }, "y"), { a: "x", b: "y" })
  })

  it("reads /conversation, and plays the last turn again beyond the last", () => {
    assert.deepStrictEqual(conversationCommandOf("/conversation asks go on"), {
      id: "asks",
      rest: "go on",
    })
    assert.isNull(conversationCommandOf("hello /conversation asks"))
    const two: ScriptedConversation = conversation("two", {
      turns: [[step.say("1")], [step.say("2")]],
    })
    assert.deepStrictEqual(stepsOf(two, 0, ""), [step.say("1")])
    assert.deepStrictEqual(stepsOf(two, 5, ""), [step.say("2")])
  })

  it("plays the conversation of a command its first message starts with", () => {
    const author = conversation("author", { plays: { command: "write-skill" }, turns: [[]] })
    const other = conversation("other", { turns: [[]] })
    assert.deepStrictEqual(commandConversationOf([other, author], "/write-skill Make one."), {
      id: "author",
      rest: "/write-skill Make one.",
    })
    assert.isNull(commandConversationOf([author], "/other-skill Make one."))
    assert.isNull(commandConversationOf([author], "Please /write-skill"))
    assert.isNull(commandConversationOf([author], "/conversation author"))
  })

  it("plays the conversation made for a run's action, or for a plugin's session by its origin", () => {
    const fix = conversation("fix", { plays: { action: "agent:fix-ci" }, turns: [[]] })
    const tidy = conversation("tidy", {
      plays: { origin: { plugin: "notes", kind: "tidy" } },
      turns: [[]],
    })
    const all = [fix, tidy]
    assert.strictEqual(openedConversationOf(all, { action: "agent:fix-ci" }), "fix")
    assert.strictEqual(
      openedConversationOf(all, { origin: { plugin: "notes", kind: "tidy" } }),
      "tidy",
    )
    assert.isUndefined(openedConversationOf(all, { origin: { plugin: "notes", kind: "other" } }))
    assert.isUndefined(openedConversationOf(all, { origin: { plugin: "other", kind: "tidy" } }))
    assert.isUndefined(openedConversationOf(all, {}))
  })

  it("skips a conversation that waits for a first message when the session opens", () => {
    const tack = conversation("tack", {
      plays: { action: "loop:new", firstMessage: "New tack." },
      turns: [[]],
    })
    const plain = conversation("plain", { plays: { action: "loop:new" }, turns: [[]] })
    assert.strictEqual(openedConversationOf([tack, plain], { action: "loop:new" }), "plain")
    assert.isUndefined(openedConversationOf([tack], { action: "loop:new" }))
  })

  it("picks, by its first message, among the conversations made for the session's action", () => {
    const tack = conversation("tack", {
      plays: { action: "loop:new", firstMessage: "New tack." },
      turns: [[]],
    })
    const plain = conversation("plain", { plays: { action: "loop:new" }, turns: [[]] })
    const other = conversation("other", {
      plays: { action: "loop:other", firstMessage: "New tack." },
      turns: [[]],
    })
    const all = [plain, other, tack]
    const here = { action: "loop:new" }
    assert.strictEqual(firstMessageConversationOf(all, here, "New tack. Try again."), "tack")
    assert.strictEqual(firstMessageConversationOf(all, here, "  New tack."), "tack")
    assert.isUndefined(firstMessageConversationOf(all, here, "Round 1."))
    assert.isUndefined(firstMessageConversationOf(all, here, "Not New tack."))
    assert.isUndefined(firstMessageConversationOf(all, {}, "New tack."))
    assert.strictEqual(
      firstMessageConversationOf(all, { action: "loop:other" }, "New tack."),
      "other",
    )
  })

  it("reads the prefix on the text a plugin sent, inside the envelope of a labelled message", () => {
    const tack = conversation("tack", {
      plays: { action: "loop:new", firstMessage: "New tack." },
      turns: [[]],
    })
    const labelled = pluginMessageOf("New tack. Go.", literal("Round 2"))
    assert.strictEqual(firstMessageConversationOf([tack], { action: "loop:new" }, labelled), "tack")
    // The envelope itself is not the text.
    assert.isUndefined(
      firstMessageConversationOf(
        [tack],
        { action: "loop:new" },
        pluginMessageOf("Round 2.", literal("New tack.")),
      ),
    )
  })

  it.effect("plays every kind of step", () =>
    Effect.gen(function* () {
      const steps: ReadonlyArray<Step> = [
        step.say("Looking."),
        step.think("Thinking"),
        step.tool({ tool: "Read", input: { file_path: "a.ts" }, result: "read" }),
        step.tool({
          tool: "Bash",
          input: { command: "false" },
          result: { code: 1 },
          isError: true,
        }),
        step.callDaive(HELLO_GREET, { name: "Ada" }),
        step.todos([{ content: "Test", status: "in_progress" }]),
        step.subagent("Search", [
          step.say("Found"),
          step.tool({ tool: "Grep", input: {}, result: "3 matches" }),
        ]),
        step.writeFile("src/a.ts", "export {}\n"),
        step.git(["status", "--short"]),
        step.result({ verdict: "pass" }),
        step.waitCue({ name: "pipeline-fails" }),
        step.say("done"),
      ]
      const { host, played, calls } = recording()
      const end = yield* playTurn(host, steps)
      assert.deepStrictEqual(end, { error: null })
      assert.deepStrictEqual(lines(played), [
        "Say: Looking.",
        "Think: Thinking",
        'ToolUse t1 Read {"file_path":"a.ts"}',
        "ToolResult t1: read",
        'ToolUse t2 Bash {"command":"false"}',
        'ToolResult t2 error: {"code":1}',
        'ToolUse t3 mcp__daive__hello_greet {"name":"Ada"}',
        "ToolResult t3: called hello_greet",
        'ToolUse t4 TodoWrite {"todos":[{"content":"Test","status":"in_progress","activeForm":"Test"}]}',
        "ToolResult t4: Todos have been modified successfully.",
        'ToolUse t5 Task {"description":"Search","prompt":"Search","subagent_type":"general-purpose"}',
        // What a subagent says is its result, not a message of the conversation; its own
        // calls (t6) stay out of it, as a real Claude Code's.
        "ToolResult t5: Found",
        'ToolUse t7 Write {"file_path":"src/a.ts","content":"export {}\\n"}',
        "ToolResult t7: wrote src/a.ts",
        'ToolUse t8 Bash {"command":"git status --short"}',
        "ToolResult t8: ok",
        // A declared result is the answer's structured output, not a call.
        'Result: {"verdict":"pass"}',
        "Say: done",
      ])
      assert.deepStrictEqual(calls, [
        'daive hello_greet {"name":"Ada"}',
        // The subagent's thread: what Claude asked it, what it said and called.
        "thread task-1 UserMessage",
        "thread task-1 AssistantText",
        "thread task-1 ToolUse",
        "thread task-1 ToolResult",
        "write src/a.ts export {}\n",
        "git status --short",
        "wait pipeline-fails",
      ])
    }),
  )

  it.effect("plays an edit as an Edit call, in order with the text around it", () =>
    Effect.gen(function* () {
      const { host, played, calls } = recording()
      const end = yield* playTurn(host, [
        step.say("Fixing."),
        step.edit({ file: "src/a.ts", old: "a", new: "b" }),
        step.say("Fixed."),
      ])
      assert.deepStrictEqual(end, { error: null })
      assert.deepStrictEqual(lines(played), [
        "Say: Fixing.",
        'ToolUse t1 Edit {"file_path":"src/a.ts","old_string":"a","new_string":"b"}',
        "ToolResult t1: edited src/a.ts",
        "Say: Fixed.",
      ])
      assert.deepStrictEqual(calls, ["edit src/a.ts a b"])
    }),
  )

  it.effect("takes the branch the person chose, and fills in their answers", () =>
    Effect.gen(function* () {
      const steps: ReadonlyArray<Step> = [
        step.askPermission({
          tool: "Bash",
          input: { command: "rm -rf build" },
          allowed: [step.say("allowed")],
          denied: [step.say("denied")],
        }),
        step.askQuestion(
          [
            {
              question: "Which base?",
              options: [{ label: "main" }, { label: "develop" }],
            },
          ],
          [step.say("Base: {answers}")],
        ),
        step.proposePlan({
          plan: "1. Test",
          approved: [step.say("approved")],
          keepPlanning: [step.say("planning")],
        }),
      ]
      const first = recording({
        decisions: [new Deny({ reason: "no" }), new Answer({ answers: { base: "main" } })],
      })
      yield* playTurn(first.host, steps)
      assert.deepStrictEqual(said(first.played), [
        "Say: denied",
        "Say: Base: main",
        "Say: approved",
      ])
      // Each ask is a call, shown before it is asked, and its result says what was decided.
      assert.deepStrictEqual(lines(first.played).slice(0, 2), [
        'ToolUse a0 Bash {"command":"rm -rf build"}',
        "ToolResult a0 error: The user doesn't want to proceed with this tool use. The tool use was rejected. Reason: no",
      ])
      assert.deepStrictEqual(first.asked[0]?.ask.grants, ["Bash(rm:*)"])
      assert.deepStrictEqual(
        first.asked.map(({ ask, place }) => [ask.tool, place.cursor.join(".")]),
        [
          ["Bash", "0"],
          ["AskUserQuestion", "1"],
          ["ExitPlanMode", "2"],
        ],
      )
      assert.deepStrictEqual(first.asked[1]?.ask.input, {
        questions: [
          {
            question: "Which base?",
            header: "",
            options: [
              { label: "main", description: "" },
              { label: "develop", description: "" },
            ],
            multiSelect: false,
          },
        ],
      })
      assert.deepStrictEqual(first.asked[2]?.place.answers, "main")

      const second = recording({ decisions: [new Allow(), new Allow(), new Deny({ reason: "" })] })
      yield* playTurn(second.host, steps)
      assert.deepStrictEqual(said(second.played), ["Say: allowed", "Say: Base: ", "Say: planning"])

      // A question declined ends the turn there.
      const third = recording({ decisions: [new Allow(), new Deny({ reason: "" })] })
      assert.deepStrictEqual(yield* playTurn(third.host, steps), { error: null })
      assert.deepStrictEqual(said(third.played), ["Say: allowed"])
    }),
  )

  it.effect("ends a turn on a failure or the quota, with Claude Code's words", () =>
    Effect.gen(function* () {
      const failing = recording()
      const failed = yield* playTurn(failing.host, [
        step.say("a"),
        step.fail("No space left"),
        step.say("never"),
      ])
      assert.deepStrictEqual(failed, { error: "No space left" })
      assert.deepStrictEqual(lines(failing.played), ["Say: a"])

      const quota = yield* playTurn(recording().host, [step.quota(90 * 60_000)])
      assert.match(quota.error ?? "", /usage limit.*90 minutes/)
      // Refused for want of quota: the host is told when the limit resets.
      assert.strictEqual(quota.refusedInMs, 90 * 60_000)
      assert.isUndefined(failed.refusedInMs)
    }),
  )

  it.effect("refuses a redirected tool of Claude Code with its reason, and plays the others", () =>
    Effect.gen(function* () {
      const redirects = [{ tools: ["ScheduleWakeup", "CronCreate"], reason: "Sleep instead." }]
      assert.strictEqual(redirectReasonOf(redirects, "CronCreate"), "Sleep instead.")
      assert.isNull(redirectReasonOf(redirects, "CronList"))
      assert.isNull(redirectReasonOf([], "CronCreate"))
      const steps = [
        step.tool({ tool: "CronCreate", input: { cron: "*/5 * * * *" }, result: "Scheduled." }),
        step.tool({ tool: "CronList", input: {}, result: "No jobs." }),
        step.say("Done."),
      ]
      const { host, played } = recording()
      yield* playTurn({ ...host, redirected: (tool) => redirectReasonOf(redirects, tool) }, steps)
      assert.deepStrictEqual(lines(played), [
        'ToolUse t1 CronCreate {"cron":"*/5 * * * *"}',
        "ToolResult t1 error: Sleep instead.",
        "ToolUse t2 CronList {}",
        "ToolResult t2: No jobs.",
        "Say: Done.",
      ])
      // A rule that says nothing (`null`) lets the call play its result.
      const free = recording()
      yield* playTurn({ ...free.host, redirected: () => null }, steps)
      assert.include(lines(free.played), "ToolResult t1: Scheduled.")
    }),
  )

  it.effect("goes on from where an ask stands, asking it again", () =>
    Effect.gen(function* () {
      const steps: ReadonlyArray<Step> = [
        step.say("before"),
        step.askPermission({
          tool: "Bash",
          input: {},
          allowed: [
            step.say("first"),
            step.askQuestion(
              [{ question: "Q", options: [{ label: "A" }] }],
              [step.say("{answers}")],
            ),
          ],
          denied: [],
        }),
        step.say("after"),
      ]
      const { host, played, asked } = recording({
        decisions: [new Answer({ answers: { Q: "A" } })],
      })
      yield* playTurn(host, steps, { cursor: [1, "allowed", 1], answers: "earlier" })
      assert.deepStrictEqual(said(played), ["Say: A", "Say: after"])
      assert.deepStrictEqual(asked[0]?.place.cursor, [1, "allowed", 1])
    }),
  )
})

/** A git runner that says what it was asked. */
const EchoGit = Layer.succeed(
  GitRunner,
  GitRunner.of({
    run: (_cwd, args) =>
      args[0] === "fail"
        ? Effect.fail(new GitFailed({ message: literal("fatal: no"), exitCode: 128 }))
        : Effect.succeed({ stdout: `git ${args.join(" ")}`, exitCode: 0, truncated: false }),
  }),
)

/** The scripted Claude Code on `home`, at pace 0. */
const claudeAt = (
  home: string,
  hub: ScriptedHub,
  conversations: ReadonlyArray<ScriptedConversation> = [],
) =>
  ScriptedClaudeCode.layer({ hub, pace: 0, conversations }).pipe(
    Layer.provide([Home.layerAt(home), EchoGit]),
  )

/** A conversation request whose asks go to `asks`, answered from `answers`. */
const requestOf = (
  cwd: string,
  options: {
    readonly id: string
    readonly resume: boolean
    readonly asks: Queue.Queue<PermissionRequest>
    readonly answers: Queue.Queue<PermissionDecision>
  },
): ConversationRequest => ({
  cwd,
  sessionId: options.id,
  resume: options.resume,
  permissionMode: "default",
  tools: [
    {
      name: "hello_greet",
      description: "Greets.",
      parameters: Schema.Struct({ name: Schema.String }),
      call: (args) => Effect.succeed({ greeted: (args as { name: string }).name }),
    },
  ],
  plugins: [],
  ask: (request) => Effect.andThen(Queue.offer(options.asks, request), Queue.take(options.answers)),
})

/** What a conversation tells beside what it says: drafts and the measures of its context. */
const ASIDE: ReadonlySet<ConversationEvent["_tag"]> = new Set([
  "ConversationDraft",
  "ContextMeasured",
  "ContextWindows",
  "SlashCommandsChanged",
])

/** The events of a conversation up to the end of its next turn, one line each, drafts and measures aside. */
const nextTurn = (events: Stream.Stream<ConversationEvent, unknown>) =>
  events.pipe(
    Stream.takeUntil((event) => event._tag === "TurnFinished"),
    Stream.filter((event) => !ASIDE.has(event._tag)),
    Stream.map((event) =>
      event._tag === "ConversationStarted"
        ? `Started ${event.model}`
        : event._tag === "AssistantText"
          ? `Text: ${event.text}`
          : event._tag === "ToolUse"
            ? `ToolUse ${event.tool}`
            : event._tag === "ToolResult"
              ? `ToolResult${event.isError ? " error" : ""}: ${event.text}`
              : event._tag === "TurnFinished"
                ? `TurnFinished${event.error === null ? "" : `: ${event.error}`}`
                : event._tag,
    ),
    Stream.runCollect,
    Effect.map((all) => [...all]),
  )

const ASKS: ScriptedConversation = conversation("checks", {
  turns: [
    [
      step.say("Checking."),
      step.askPermission({
        tool: "Bash",
        input: { command: "npm test" },
        allowed: [step.say("Tests green.")],
        denied: [step.say("Running nothing.")],
      }),
    ],
    [step.writeFile("notes/today.md", "# Today\n"), step.writeFile("../escape.md", "no")],
    [step.git(["log", "-1"]), step.git(["fail"]), step.callDaive(HELLO_GREET, { name: "Ada" })],
    [
      step.say("Editing."),
      step.edit({ file: "notes/today.md", old: "Today", new: "Tomorrow" }),
      step.edit({ file: "notes/today.md", old: "Nope", new: "x" }),
      step.edit({ file: "../escape.md", old: "a", new: "b" }),
      step.say("Edited."),
    ],
  ],
})

describe("ScriptedClaudeCode", () => {
  it.live("plays echo by default, a conversation on /conversation, and keeps the transcript", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-scripted-" })
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-cwd-" })
      const hub = new ScriptedHub()
      const asks = yield* Queue.unbounded<PermissionRequest>()
      const answers = yield* Queue.unbounded<PermissionDecision>()

      yield* Effect.gen(function* () {
        const claude = yield* ClaudeCode
        const chat = yield* claude.open(requestOf(cwd, { id: "s1", resume: false, asks, answers }))
        yield* chat.send("hi")
        assert.deepStrictEqual(yield* nextTurn(chat.events), [
          "Started scripted",
          "Text: echo: hi",
          "TurnFinished",
        ])

        yield* chat.send("/conversation checks")
        const asked = yield* Queue.take(asks)
        assert.strictEqual(asked.tool, "Bash")
        yield* Queue.offer(answers, new Allow())
        assert.deepStrictEqual(yield* nextTurn(chat.events), [
          "Text: Checking.",
          "ToolUse Bash",
          "ToolResult: ",
          "Text: Tests green.",
          "TurnFinished",
        ])

        // Files are written for real, under the session's folder only.
        yield* chat.send("next")
        assert.deepStrictEqual(yield* nextTurn(chat.events), [
          "ToolUse Write",
          `ToolResult: File created successfully at: ${cwd}/notes/today.md`,
          "ToolUse Write",
          "ToolResult error: ../escape.md is outside the working directory.",
          "TurnFinished",
        ])
        assert.strictEqual(yield* fs.readFileString(`${cwd}/notes/today.md`), "# Today\n")
        assert.isFalse(yield* fs.exists(`${cwd}/../escape.md`))

        // Git through the runner, Daive's tools for real.
        yield* chat.send("again")
        assert.deepStrictEqual(yield* nextTurn(chat.events), [
          "ToolUse Bash",
          "ToolResult: git log -1",
          "ToolUse Bash",
          "ToolResult error: fatal: no",
          "ToolUse mcp__daive__hello_greet",
          'ToolResult: {"greeted":"Ada"}',
          "TurnFinished",
        ])

        // An edit changes the file on the disk, and tells it as the Edit tool does.
        yield* chat.send("edit")
        const edited = yield* nextTurn(chat.events)
        assert.match(edited[4] ?? "", /^ToolResult error: String to replace not found in file/)
        assert.deepStrictEqual(
          edited.filter((_, index) => index !== 4),
          [
            "Text: Editing.",
            "ToolUse Edit",
            "ToolResult: The file notes/today.md has been updated successfully.",
            "ToolUse Edit",
            "ToolUse Edit",
            "ToolResult error: ../escape.md is outside the working directory.",
            "Text: Edited.",
            "TurnFinished",
          ],
        )
        assert.strictEqual(yield* fs.readFileString(`${cwd}/notes/today.md`), "# Tomorrow\n")

        const transcript = yield* claude.transcript("s1", cwd)
        assert.deepStrictEqual(
          transcript.slice(0, 3).map((event) => event._tag),
          ["UserMessage", "AssistantText", "UserMessage"],
        )
        const [past] = yield* claude.pastSessions(10)
        assert.strictEqual(past?.id, "s1")
        assert.strictEqual(past?.cwd, cwd)
      }).pipe(Effect.provide(claudeAt(home, hub, [ASKS])), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("holds on a cue until it happens, and ends a turn the person interrupts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-scripted-" })
      const hub = new ScriptedHub()
      const asks = yield* Queue.unbounded<PermissionRequest>()
      const answers = yield* Queue.unbounded<PermissionDecision>()
      const waits = conversation("waits", {
        turns: [
          [step.say("waiting"), step.waitCue({ name: "pipeline-fails" }), step.say("it failed")],
        ],
      })

      yield* Effect.gen(function* () {
        const claude = yield* ClaudeCode
        const chat = yield* claude.open(requestOf(home, { id: "s2", resume: false, asks, answers }))
        const turn = yield* Effect.forkChild(nextTurn(chat.events))
        yield* chat.send("/conversation waits")
        while (!hub.waitedFor.includes("pipeline-fails")) yield* Effect.sleep("5 millis")
        assert.strictEqual(yield* hub.happen("pipeline-fails"), 1)
        assert.deepStrictEqual(yield* Fiber.join(turn), [
          "Started scripted",
          "Text: waiting",
          "Text: it failed",
          "TurnFinished",
        ])

        // Back to echo, whose `hang` waits until interrupted.
        yield* chat.send("/conversation echo hang")
        while (!hub.waitedFor.includes("hang")) yield* Effect.sleep("5 millis")
        yield* chat.interrupt
        assert.deepStrictEqual(yield* nextTurn(chat.events), ["TurnFinished"])
        assert.deepStrictEqual(hub.waitedFor, [])

        // `after <cue> <message>`: echo answers once the cue happened.
        const later = yield* Effect.forkChild(nextTurn(chat.events))
        yield* chat.send("/conversation echo after later hi")
        while (!hub.waitedFor.includes("later")) yield* Effect.sleep("5 millis")
        assert.strictEqual(yield* hub.happen("later"), 1)
        assert.deepStrictEqual(yield* Fiber.join(later), ["Text: echo: hi", "TurnFinished"])
      }).pipe(Effect.provide(claudeAt(home, hub, [waits])), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("asks again, after a restart, what the restart cut", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-scripted-" })
      const asks = yield* Queue.unbounded<PermissionRequest>()
      const answers = yield* Queue.unbounded<PermissionDecision>()
      const hub = new ScriptedHub()

      // A first Daive: the ask is open when it stops.
      const firstId = yield* Effect.gen(function* () {
        const claude = yield* ClaudeCode
        const chat = yield* claude.open(requestOf(home, { id: "s3", resume: false, asks, answers }))
        yield* chat.send("/conversation checks")
        return (yield* Queue.take(asks)).id
      }).pipe(Effect.provide(claudeAt(home, hub, [ASKS])), Effect.scoped)

      // A second Daive on the same home: the next message lets the cut turn go on, from its ask.
      yield* Effect.gen(function* () {
        const claude = yield* ClaudeCode
        const chat = yield* claude.open(requestOf(home, { id: "s3", resume: true, asks, answers }))
        const turn = yield* Effect.forkChild(nextTurn(chat.events))
        yield* chat.send("continue")
        const again = yield* Queue.take(asks)
        assert.strictEqual(again.id, firstId)
        assert.deepStrictEqual(again.input, { command: "npm test" })
        yield* Queue.offer(answers, new Deny({ reason: "not now" }))
        assert.deepStrictEqual(yield* Fiber.join(turn), [
          "Started scripted",
          "ToolUse Bash",
          "ToolResult error: The user doesn't want to proceed with this tool use. The tool use was rejected. Reason: not now",
          "Text: Running nothing.",
          "TurnFinished",
        ])

        // The turn after it is the conversation's next one.
        yield* chat.send("then")
        const next = yield* nextTurn(chat.events)
        assert.strictEqual(next[0], "ToolUse Write")

        const transcript = yield* claude.transcript("s3", home)
        assert.deepStrictEqual(
          transcript.slice(0, 7).map((event) => event._tag),
          // The cut call was kept, then asked again after the message that let it go on.
          [
            "UserMessage",
            "AssistantText",
            "ToolUse",
            "UserMessage",
            "ToolUse",
            "ToolResult",
            "AssistantText",
          ],
        )
      }).pipe(Effect.provide(claudeAt(home, hub, [ASKS])), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("plays the conversation its first message picks, and a cue's choice still wins", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-scripted-" })
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-cwd-" })
      const hub = new ScriptedHub()
      const asks = yield* Queue.unbounded<PermissionRequest>()
      const answers = yield* Queue.unbounded<PermissionDecision>()
      const said = (text: string) => ["Started scripted", `Text: ${text}`, "TurnFinished"]
      const conversations = [
        conversation("loop-new-tack", {
          plays: { action: "loop:new", firstMessage: "New tack." },
          turns: [[step.say("tack")]],
        }),
        conversation("loop", { plays: { action: "loop:new" }, turns: [[step.say("default")]] }),
        conversation("loop-stuck", { turns: [[step.say("stuck")]] }),
      ]
      const opened = (id: string) => ({
        ...requestOf(cwd, { id, resume: false, asks, answers }),
        action: "loop:new",
      })

      yield* Effect.gen(function* () {
        const claude = yield* ClaudeCode
        const start = yield* claude.open(opened("a"))
        yield* start.send("Round 1. Make it pass.")
        assert.deepStrictEqual(yield* nextTurn(start.events), said("default"))

        const tack = yield* claude.open(opened("b"))
        yield* tack.send(pluginMessageOf("New tack. Another way.", literal("Round 5")))
        assert.deepStrictEqual(yield* nextTurn(tack.events), said("tack"))
        // Its conversation stays: the next message does not choose again.
        yield* tack.send("Round 6.")
        assert.deepStrictEqual(yield* nextTurn(tack.events), ["Text: tack", "TurnFinished"])

        // A cue chose for the next session of the action: it wins over the first message.
        assert.isTrue(hub.playNext("loop-stuck", "loop:new"))
        const chosen = yield* claude.open(opened("c"))
        yield* chosen.send("New tack.")
        assert.deepStrictEqual(yield* nextTurn(chosen.events), said("stuck"))
      }).pipe(Effect.provide(claudeAt(home, hub, conversations)), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses two conversations of one id", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-scripted-" })
      const exit = yield* Effect.exit(
        Layer.build(claudeAt(home, new ScriptedHub(), [conversation("echo", { turns: [] })])).pipe(
          Effect.scoped,
        ),
      )
      assert.isTrue(exit._tag === "Failure")
      if (exit._tag === "Failure")
        assert.include(Cause.pretty(exit.cause), "Two scripted conversations")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
