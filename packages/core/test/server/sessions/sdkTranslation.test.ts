import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Allow, Answer, Deny, type PermissionRequest } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import {
  contextOf,
  eventsOf,
  modeInEffectOf,
  optionsOf,
  permissionResultOf,
  quotaOf,
  RefusalSignals,
  refusalLineOf,
  type ToolsServer,
  transcriptEventsOf,
  userEvents,
} from "../../../src/server/sessions/adapters/sdkTranslation.ts"
import { zodShapeOf } from "../../../src/server/sessions/adapters/zodShape.ts"
import type { ConversationRequest } from "../../../src/server/sessions/index.ts"

/*
 * What the adapter of the real Claude Code says to the Agent SDK and reads of it: pure functions,
 * read without the adapter nor the SDK (`ClaudeCodeSdk.guard.test.ts` is the one test that loads
 * the adapter). The SDK's own types are not imported here.
 */

/** A message of a process, as the Agent SDK types it. */
type SDKMessage = Parameters<typeof eventsOf>[0]
/** An answer of `/usage`, as the Agent SDK types it. */
type SDKControlGetUsageResponse = Parameters<typeof quotaOf>[0]

/** A message of a process, as far as `eventsOf` reads one. */
const sent = (message: object) => message as SDKMessage

describe("eventsOf", () => {
  it("reads what Claude thought, wrote and called, in order", () => {
    const events = eventsOf(
      sent({
        type: "assistant",
        parent_tool_use_id: null,
        message: {
          content: [
            { type: "thinking", thinking: "…" },
            { type: "text", text: "Reading it." },
            { type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } },
          ],
        },
      }),
    )
    assert.deepStrictEqual(
      events.map((event) => event._tag),
      ["AssistantThinking", "AssistantText", "ToolUse"],
    )
  })

  it("lists the tasks that run in the background, Claude Code's own watchers left out", () => {
    const task = (id: string, ambient?: boolean) => ({
      task_id: id,
      task_type: "local_bash",
      description: id,
      ...(ambient === undefined ? {} : { ambient }),
    })
    const [running] = eventsOf(
      sent({
        type: "system",
        subtype: "background_tasks_changed",
        tasks: [task("watch"), task("agent", false), task("watcher", true)],
      }),
    )
    assert.strictEqual(running?._tag, "TasksRunning")
    if (running?._tag !== "TasksRunning") return
    assert.deepStrictEqual(
      running.tasks.map((one) => one.task),
      ["watch", "agent"],
    )
    assert.deepStrictEqual(
      eventsOf(sent({ type: "system", subtype: "background_tasks_changed", tasks: [] })),
      [{ _tag: "TasksRunning", tasks: [] }],
    )
  })

  it("reads what a tool returned, cut to what a conversation keeps", () => {
    const [result] = eventsOf(
      sent({
        type: "user",
        parent_tool_use_id: null,
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: "t1",
              is_error: true,
              content: [{ type: "text", text: "x".repeat(10_000) }],
            },
          ],
        },
      }),
    )
    assert.strictEqual(result?._tag, "ToolResult")
    if (result?._tag !== "ToolResult") return
    assert.isTrue(result.isError)
    assert.strictEqual(result.text.length, 4000)
  })

  it("leaves out what a subagent does", () => {
    assert.deepStrictEqual(
      eventsOf(
        sent({
          type: "assistant",
          parent_tool_use_id: "t9",
          message: { content: [{ type: "text", text: "inside" }] },
        }),
      ),
      [],
    )
  })

  it("ends a turn with what it cost, and why it failed if it did", () => {
    const [, done] = eventsOf(
      sent({
        type: "result",
        subtype: "success",
        is_error: false,
        result: "ok",
        total_cost_usd: 0.5,
        duration_ms: 1200,
        modelUsage: {
          "claude-opus": {
            inputTokens: 10,
            outputTokens: 20,
            cacheReadInputTokens: 300,
            cacheCreationInputTokens: 40,
            webSearchRequests: 1,
            costUSD: 0.5,
            contextWindow: 200_000,
            maxOutputTokens: 32_000,
          },
        },
      }),
    )
    assert.deepStrictEqual(
      { ...done },
      {
        _tag: "TurnFinished",
        error: null,
        costUsd: 0.5,
        reportedUsd: 0.5,
        usage: {
          models: {
            "claude-opus": {
              input: 10,
              output: 20,
              cacheRead: 300,
              cacheWrite: 40,
              webSearches: 1,
              costUsd: 0.5,
            },
          },
        },
        durationMs: 1200,
      },
    )
    const [, failed] = eventsOf(
      sent({
        type: "result",
        subtype: "error_max_turns",
        is_error: true,
        errors: [],
        total_cost_usd: 0,
        duration_ms: 1,
      }),
    )
    assert.strictEqual(failed?._tag === "TurnFinished" ? failed.error : null, "error_max_turns")
    assert.strictEqual(failed?._tag === "TurnFinished" ? failed.limit : null, "turns")
    // A crash's zero is no total: the session keeps its own.
    assert.strictEqual(failed?._tag === "TurnFinished" ? failed.reportedUsd : undefined, null)
  })

  describe("a turn Claude Code refused for want of quota", () => {
    const failure = {
      type: "result",
      subtype: "success",
      is_error: true,
      result: "Claude usage limit reached.",
      total_cost_usd: 0.1,
      duration_ms: 5,
    }
    const rejected = (info: object) =>
      sent({
        type: "rate_limit_event",
        rate_limit_info: { status: "rejected", ...info },
      })
    const limitedAssistant = sent({
      type: "assistant",
      parent_tool_use_id: null,
      error: "rate_limit",
      message: { role: "assistant", content: [{ type: "text", text: "You've hit your limit." }] },
    })
    const refusedBy = (...messages: ReadonlyArray<SDKMessage>) => {
      const refusals = new RefusalSignals()
      return messages.flatMap((message) => eventsOf(message, undefined, refusals))
    }
    const tags = (events: ReadonlyArray<{ readonly _tag: string }>) => events.map((e) => e._tag)

    it("is told, right before the end in error, by a rejected event alone", () => {
      const events = refusedBy(
        rejected({ rateLimitType: "five_hour", resetsAt: 1_800_000_000 }),
        sent(failure),
      )
      assert.deepStrictEqual(tags(events), ["ContextWindows", "TurnRefused", "TurnFinished"])
      assert.deepStrictEqual(events[1], {
        _tag: "TurnRefused",
        window: "session",
        model: null,
        resetsAt: 1_800_000_000_000,
      })
    })

    it("is told by the assistant's rate limit error alone, with no time", () => {
      const events = refusedBy(limitedAssistant, sent(failure))
      assert.deepStrictEqual(events[1], {
        _tag: "TurnRefused",
        window: "session",
        model: null,
        resetsAt: null,
      })
    })

    it("keeps the sentence Claude Code made out of the conversation", () => {
      assert.deepStrictEqual(refusedBy(limitedAssistant), [])
    })

    it("names the window, and the model of a model's week", () => {
      const window = (rateLimitType: string) => {
        const events = refusedBy(
          rejected({ rateLimitType, resetsAt: 1_800_000_000_000 }),
          sent(failure),
        )
        const refused = events.find((event) => event._tag === "TurnRefused")
        return refused?._tag === "TurnRefused" ? [refused.window, refused.model] : null
      }
      assert.deepStrictEqual(window("seven_day"), ["week", null])
      assert.deepStrictEqual(window("seven_day_opus"), ["model", "Opus"])
      assert.deepStrictEqual(window("seven_day_sonnet"), ["model", "Sonnet"])
      assert.deepStrictEqual(window("seven_day_overage_included"), ["session", null])
    })

    it("ignores the time of the extra usage's own limits", () => {
      for (const info of [
        { rateLimitType: "overage", resetsAt: 1_800_000_000 },
        { rateLimitType: "five_hour", errorCode: "credits_required", resetsAt: 1_800_000_000 },
      ]) {
        const events = refusedBy(rejected(info), sent(failure))
        assert.strictEqual((events[1] as { resetsAt: number | null }).resetsAt, null)
      }
    })

    it("reads a time that is not one as none", () => {
      const events = refusedBy(rejected({ rateLimitType: "five_hour", resetsAt: 0 }), sent(failure))
      assert.strictEqual((events[1] as { resetsAt: number | null }).resetsAt, null)
    })

    it("tells nothing of a turn that ends well after a rejected event: extra usage took over", () => {
      const events = refusedBy(
        rejected({ rateLimitType: "five_hour", resetsAt: 1_800_000_000 }),
        sent({ ...failure, is_error: false, result: "done" }),
      )
      assert.deepStrictEqual(tags(events), ["ContextWindows", "TurnFinished"])
      // And its signal does not leak into the next turn.
      const next = refusedBy(sent(failure))
      assert.deepStrictEqual(tags(next), ["ContextWindows", "TurnFinished"])
    })

    it("tells nothing of an end on a limit of turns or budget, nor without a signal", () => {
      for (const subtype of ["error_max_turns", "error_max_budget_usd"]) {
        const events = refusedBy(limitedAssistant, sent({ ...failure, subtype, errors: [] }))
        assert.deepStrictEqual(tags(events), ["ContextWindows", "TurnFinished"])
      }
      assert.deepStrictEqual(tags(refusedBy(sent(failure))), ["ContextWindows", "TurnFinished"])
    })

    it("counts an error subtype other than a limit as a failed end", () => {
      const events = refusedBy(
        limitedAssistant,
        sent({ ...failure, subtype: "error_during_execution", errors: ["boom"] }),
      )
      assert.deepStrictEqual(tags(events), ["ContextWindows", "TurnRefused", "TurnFinished"])
    })

    it("gives the journal one line per refusal, of types, statuses and times only", () => {
      const refusals = new RefusalSignals()
      const lineOf = (message: SDKMessage) =>
        refusalLineOf(message, refusals, eventsOf(message, undefined, refusals))
      assert.strictEqual(
        lineOf(rejected({ rateLimitType: "seven_day", resetsAt: 1_800_000_000 })),
        null,
      )
      const line = lineOf(sent(failure))
      assert.deepStrictEqual(line, {
        window: "week",
        model: null,
        resetsAt: 1_800_000_000_000,
        subtype: "success",
        status: "rejected",
        rateLimitType: "seven_day",
      })
      assert.notInclude(JSON.stringify(line), "usage limit reached")
      // The assistant's error alone: no status nor type was told.
      lineOf(limitedAssistant)
      assert.deepStrictEqual(lineOf(sent(failure)), {
        window: "session",
        model: null,
        resetsAt: null,
        subtype: "success",
        status: null,
        rateLimitType: null,
      })
      // A failed end with no signal: no line.
      assert.strictEqual(lineOf(sent(failure)), null)
    })
  })

  it("measures the context of a call of the main conversation, before what it holds", () => {
    const events = eventsOf(
      sent({
        type: "assistant",
        parent_tool_use_id: null,
        message: {
          model: "claude-opus-5-5",
          usage: {
            input_tokens: 6,
            cache_creation_input_tokens: 1200,
            cache_read_input_tokens: 40_000,
            output_tokens: 300,
          },
          content: [{ type: "text", text: "Done." }],
        },
      }),
    )
    assert.deepStrictEqual(events[0], {
      _tag: "ContextMeasured",
      model: "claude-opus-5-5",
      inputTokens: 6,
      cacheCreationTokens: 1200,
      cacheReadTokens: 40_000,
      outputTokens: 300,
    })
    assert.strictEqual(events[1]?._tag, "AssistantText")
    assert.isNull(contextOf({ content: [] }))
  })

  it("tells the windows of the models a turn called, before it ends", () => {
    const [windows, done] = eventsOf(
      sent({
        type: "result",
        subtype: "success",
        is_error: false,
        result: "ok",
        total_cost_usd: 0.5,
        duration_ms: 1200,
        modelUsage: {
          "claude-opus-5-5[1m]": { contextWindow: 1_000_000, canonicalModel: "claude-opus-5-5" },
          "claude-haiku-5-5": { contextWindow: 200_000 },
          broken: { contextWindow: 0 },
        },
      }),
    )
    assert.deepStrictEqual(windows, {
      _tag: "ContextWindows",
      windows: [
        { model: "claude-opus-5-5[1m]", canonical: "claude-opus-5-5", tokens: 1_000_000 },
        { model: "claude-haiku-5-5", canonical: null, tokens: 200_000 },
      ],
    })
    assert.strictEqual(done?._tag, "TurnFinished")
  })

  it("replaces the slash commands when Claude Code pushes a new list", () => {
    const events = eventsOf(
      sent({
        type: "system",
        subtype: "commands_changed",
        commands: [
          { name: "compact", description: "Compacts.", argumentHint: "", builtin: true },
          { name: "review-pr", description: "Reviews a PR.", argumentHint: "[pr]" },
          { name: "docs:search (MCP)", description: "", argumentHint: "  " },
        ],
      }),
    )
    assert.deepStrictEqual(events, [
      {
        _tag: "SlashCommandsChanged",
        slashCommands: [
          { name: "compact", description: "Compacts.", argumentHint: null, builtin: true },
          { name: "review-pr", description: "Reviews a PR.", argumentHint: "[pr]", builtin: false },
          { name: "docs:search (MCP)", description: "", argumentHint: null, builtin: false },
        ],
      },
    ])
    assert.deepStrictEqual(eventsOf(sent({ type: "system", subtype: "status" })), [])
  })
})

describe("userEvents", () => {
  it("reads what the person wrote from a transcript", () => {
    assert.deepStrictEqual(
      userEvents({ content: "hello" }).map((event) => ({ ...event })),
      [{ _tag: "UserMessage", text: "hello" }],
    )
  })
})

describe("transcriptEventsOf", () => {
  /** What a notice of the events says: its key. */
  const told = (message: object) =>
    transcriptEventsOf(message).map((event) =>
      event._tag === "SessionNotice" && "key" in event.text ? event.text.key : event._tag,
    )

  it("reads Claude's and the person's messages", () => {
    assert.deepStrictEqual(
      told({ type: "assistant", message: { content: [{ type: "text", text: "hi" }] } }),
      ["AssistantText"],
    )
    assert.deepStrictEqual(told({ type: "user", message: { content: "hello" } }), ["UserMessage"])
    assert.deepStrictEqual(told({ type: "system", message: {} }), [])
  })

  it("tells a task's report and a compaction's summary as notices, never as my messages", () => {
    assert.deepStrictEqual(
      told({
        type: "user",
        origin: { kind: "task-notification", runId: "r1" },
        message: { content: "<task-notification>done</task-notification>" },
      }),
      ["core.sessions.taskReportedPast"],
    )
    assert.deepStrictEqual(
      told({ type: "user", isCompactSummary: true, message: { content: "Summary of before" } }),
      ["core.sessions.compactedPlain"],
    )
  })

  it("changes nothing when the marks are absent or not what they should be", () => {
    for (const marks of [
      { origin: "task-notification" },
      { origin: { kind: 1 } },
      { isCompactSummary: "yes" },
    ]) {
      assert.deepStrictEqual(told({ type: "user", ...marks, message: { content: "mine" } }), [
        "UserMessage",
      ])
    }
  })
})

describe("permissionResultOf", () => {
  const input = { command: "ls" }

  it("tells Claude Code what the person decided", () => {
    assert.deepStrictEqual(permissionResultOf(new Allow(), input), {
      behavior: "allow",
      updatedInput: input,
    })
    assert.deepStrictEqual(permissionResultOf(new Deny({ reason: "no" }), input), {
      behavior: "deny",
      message: "no",
    })
  })

  it("lets a subagent's call go on with the input Daive rendered", () => {
    assert.deepStrictEqual(
      permissionResultOf({ _tag: "AllowWith", input: { prompt: "<daive-agent>" } }, input),
      { behavior: "allow", updatedInput: { prompt: "<daive-agent>" } },
    )
  })

  it("gives the answers to its questions in the call's input", () => {
    assert.deepStrictEqual(
      permissionResultOf(new Answer({ answers: { "Which one?": "The first" } }), { questions: [] }),
      {
        behavior: "allow",
        updatedInput: { questions: [], answers: { "Which one?": "The first" } },
      },
    )
  })
})

describe("zodShapeOf", () => {
  it("gives the model each parameter with its description", () => {
    const shape = zodShapeOf(
      Schema.Struct({
        name: Schema.String.annotate({ description: "Who to greet." }),
        times: Schema.optionalKey(Schema.Number),
      }),
    )
    assert.deepStrictEqual(Object.keys(shape), ["name", "times"])
    assert.strictEqual(shape.name?.description, "Who to greet.")
    assert.isTrue(shape.times?.safeParse(undefined).success)
  })

  it("gives no parameter for a tool that takes none", () => {
    assert.deepStrictEqual(zodShapeOf(Schema.Struct({})), {})
  })
})

describe("quotaOf", () => {
  /** An answer of `/usage` with these windows. */
  const usage = (rateLimits: SDKControlGetUsageResponse["rate_limits"]) =>
    ({
      rate_limits_available: rateLimits !== null,
      rate_limits: rateLimits,
    }) as SDKControlGetUsageResponse

  it("reads the session's window, the week's, then each model's week", () => {
    const windows = quotaOf(
      usage({
        five_hour: { utilization: 42, resets_at: "2026-12-12T15:00:00Z" },
        seven_day: { utilization: 64, resets_at: null },
        seven_day_opus: { utilization: 10, resets_at: null },
        model_scoped: [{ display_name: "Fable", utilization: 91, resets_at: null }],
      }),
    )
    assert.deepStrictEqual(
      windows.map(({ kind, model, utilization, resetsAt }) => [kind, model, utilization, resetsAt]),
      [
        ["session", null, 42, Date.parse("2026-12-12T15:00:00Z")],
        ["week", null, 64, null],
        ["model", "Fable", 91, null],
        ["model", "Opus", 10, null],
      ],
    )
  })

  it("leaves out a window it did not measure, and a model listed twice", () => {
    const windows = quotaOf(
      usage({
        five_hour: { utilization: null, resets_at: null },
        seven_day_opus: { utilization: 10, resets_at: "not a date" },
        model_scoped: [{ display_name: "Opus", utilization: 12, resets_at: null }],
      }),
    )
    assert.deepStrictEqual(
      windows.map(({ model, utilization }) => [model, utilization]),
      [["Opus", 12]],
    )
  })

  it("gives none when the plan's limits do not apply", () => {
    assert.deepStrictEqual(quotaOf(usage(null)), [])
  })
})

describe("modeInEffectOf", () => {
  it("keeps the mode Claude Code answers, not the one asked", () => {
    assert.strictEqual(modeInEffectOf({ mode: "default" }, "auto"), "default")
    assert.strictEqual(modeInEffectOf({ mode: "auto" }, "auto"), "auto")
  })

  it("keeps the one asked when the answer names none Daive knows", () => {
    assert.strictEqual(modeInEffectOf(undefined, "plan"), "plan")
    assert.strictEqual(modeInEffectOf({}, "plan"), "plan")
    assert.strictEqual(modeInEffectOf({ mode: "dontAsk" }, "plan"), "plan")
  })
})

describe("optionsOf", () => {
  const request = (isolated?: boolean): ConversationRequest => ({
    cwd: "/tmp/somewhere",
    sessionId: "s1",
    resume: false,
    permissionMode: "default",
    tools: [],
    plugins: [],
    ...(isolated === undefined ? {} : { isolated }),
    ask: () => Effect.die("no ask"),
  })
  const closing = new AbortController().signal
  /** The server of the tools, as the adapter would serve them: here, what it was given. */
  const serve = ((tools: unknown) => ({
    type: "sdk",
    name: "daive",
    tools,
  })) as unknown as ToolsServer

  it("reads every setting, as the CLI does, unless the session is isolated", () => {
    const usual = optionsOf(request(), { HOME: "/home" }, closing, serve)
    assert.isUndefined(usual.settingSources)
    assert.deepStrictEqual(usual.env, { HOME: "/home" })
    const isolated = optionsOf(request(true), { HOME: "/home" }, closing, serve)
    assert.deepStrictEqual(isolated.settingSources, [])
    assert.deepStrictEqual(isolated.env, { HOME: "/home", ENABLE_CLAUDEAI_MCP_SERVERS: "false" })
  })

  it("says which subagent asks, when one does", async () => {
    const asked: Array<PermissionRequest> = []
    const options = optionsOf(
      {
        ...request(),
        ask: (given) =>
          Effect.sync(() => {
            asked.push(given)
            return new Allow()
          }),
      },
      {},
      closing,
      serve,
    )
    const canUseTool = options.canUseTool
    if (canUseTool === undefined) return assert.fail("no canUseTool")
    const signal = new AbortController().signal
    await canUseTool(
      "Bash",
      { command: "ls" },
      { signal, toolUseID: "u1", requestId: "q1", agentID: "agent-1" },
    )
    await canUseTool("Bash", { command: "ls" }, { signal, toolUseID: "u2", requestId: "q2" })
    assert.deepStrictEqual(
      asked.map((request) => [request.id, request.task]),
      [
        ["u1", "agent-1"],
        ["u2", undefined],
      ],
    )
  })

  it("has Daive wait for the usage limit, not Claude Code as well", () => {
    assert.deepStrictEqual(optionsOf(request(), {}, closing, serve).settings, {
      autoContinueAtUsageLimit: false,
    })
    assert.deepStrictEqual(optionsOf(request(true), {}, closing, serve).settings, {
      autoContinueAtUsageLimit: false,
    })
  })

  it("takes the project's configuration from the workspace's folder in a worktree", () => {
    assert.notProperty(optionsOf(request(), {}, closing, serve), "projectConfigRoot")
    const inWorktree = optionsOf(
      { ...request(), cwd: "/repo/.claude/worktrees/mr-12", configRoot: "/repo" },
      {},
      closing,
      serve,
    )
    assert.strictEqual(inWorktree.cwd, "/repo/.claude/worktrees/mr-12")
    assert.strictEqual(inWorktree.projectConfigRoot, "/repo")
  })

  it("gives no MCP server but Daive's own, and only when the session has tools", () => {
    const bare = optionsOf(request(), { HOME: "/home" }, closing, serve)
    assert.isUndefined(bare.mcpServers)
    assert.isUndefined(bare.allowedTools)
    assert.isUndefined(bare.disallowedTools)
    const tooled = optionsOf(
      {
        ...request(),
        tools: [
          {
            name: "hello_greet",
            description: "Greets.",
            parameters: Schema.Struct({ name: Schema.String }),
            call: () => Effect.succeed(null),
          },
        ],
        disallowedTools: ["WebFetch"],
        plugins: ["/plugins/notes/claude"],
      },
      { HOME: "/home" },
      closing,
      serve,
    )
    assert.deepStrictEqual(Object.keys(tooled.mcpServers ?? {}), ["daive"])
    assert.deepStrictEqual(tooled.allowedTools, ["mcp__daive__hello_greet"])
    assert.deepStrictEqual(tooled.disallowedTools, ["WebFetch"])
    assert.deepStrictEqual(tooled.plugins, [{ type: "local", path: "/plugins/notes/claude" }])
  })

  it("opens Claude Code's own tools as the session names them: all, none, or those listed", () => {
    // Absent: Claude Code's default set, nothing passed.
    const all = optionsOf(request(), { HOME: "/home" }, closing, serve)
    assert.notProperty(all, "tools")
    // Empty: none of them (the SDK passes it as `--tools=`).
    const none = optionsOf({ ...request(), builtinTools: [] }, { HOME: "/home" }, closing, serve)
    assert.deepStrictEqual(none.tools, [])
    // Listed: those alone, Daive's own tools still served beside them, the refusals still applied.
    const some = optionsOf(
      {
        ...request(),
        builtinTools: ["Read", "Grep"],
        disallowedTools: ["Grep"],
        tools: [
          {
            name: "hello_greet",
            description: "Greets.",
            parameters: Schema.Struct({ name: Schema.String }),
            call: () => Effect.succeed(null),
          },
        ],
      },
      { HOME: "/home" },
      closing,
      serve,
    )
    assert.deepStrictEqual(some.tools, ["Read", "Grep"])
    assert.deepStrictEqual(some.disallowedTools, ["Grep"])
    assert.deepStrictEqual(some.allowedTools, ["mcp__daive__hello_greet"])
  })

  it("hooks Claude Code's writes only when the request has `afterWrite`", async () => {
    assert.notProperty(optionsOf(request(), {}, closing, serve), "hooks")
    const asked: Array<[string, string]> = []
    const hooked = optionsOf(
      {
        ...request(),
        afterWrite: (file, toolUseId) =>
          Effect.sync(() => {
            asked.push([file, toolUseId])
            return file.endsWith(".ts") ? "Daive reloaded the plugin hello." : null
          }),
      },
      {},
      closing,
      serve,
    )
    const [matcher] = hooked.hooks?.PostToolUse ?? []
    assert.strictEqual(matcher?.matcher, "Write|Edit|MultiEdit")
    const [hook] = matcher?.hooks ?? []
    assert.isDefined(hook)
    if (hook === undefined) return
    const signal = new AbortController().signal
    const input = (tool: string, file: string) => ({
      hook_event_name: "PostToolUse" as const,
      session_id: "s1",
      transcript_path: "/tmp/t.jsonl",
      cwd: "/repo",
      tool_name: tool,
      tool_input: { file_path: file },
      tool_response: {},
      tool_use_id: "tu1",
    })
    assert.deepStrictEqual(
      await hook(input("Edit", "plugins/hello/src/server/x.ts"), "tu1", { signal }),
      {
        hookSpecificOutput: {
          hookEventName: "PostToolUse",
          additionalContext: "Daive reloaded the plugin hello.",
        },
      },
    )
    assert.deepStrictEqual(await hook(input("Write", "/repo/README.md"), "tu2", { signal }), {})
    assert.deepStrictEqual(await hook(input("Read", "/repo/x.ts"), "tu3", { signal }), {})
    assert.deepStrictEqual(asked, [
      ["/repo/plugins/hello/src/server/x.ts", "tu1"],
      ["/repo/README.md", "tu2"],
    ])
  })

  it("refuses Claude Code's redirected tools with their reason, and hooks nothing without one", async () => {
    assert.notProperty(optionsOf({ ...request(), redirects: [] }, {}, closing, serve), "hooks")
    const reason =
      "This would die with the process. Use core_sleep_until to wait once, even across a restart."
    const options = optionsOf(
      {
        ...request(),
        redirects: [
          { tools: ["ScheduleWakeup", "CronCreate"], reason },
          { tools: ["WebFetch"], reason: "Use the fetch of Daive." },
        ],
      },
      {},
      closing,
      serve,
    )
    assert.notProperty(options.hooks ?? {}, "PostToolUse")
    const matchers = options.hooks?.PreToolUse ?? []
    assert.deepStrictEqual(
      matchers.map((one) => one.matcher),
      ["ScheduleWakeup|CronCreate", "WebFetch"],
    )
    const [hook] = matchers[0]?.hooks ?? []
    assert.isDefined(hook)
    if (hook === undefined) return
    const signal = new AbortController().signal
    const call = (tool: string) => ({
      hook_event_name: "PreToolUse" as const,
      session_id: "s1",
      transcript_path: "/tmp/t.jsonl",
      cwd: "/repo",
      tool_name: tool,
      tool_input: { cron: "*/5 * * * *", prompt: "check the deploy", durable: true },
      tool_use_id: "tu1",
    })
    assert.deepStrictEqual(await hook(call("CronCreate"), "tu1", { signal }), {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    })
    // Its own tools only: what the matcher would let through says nothing.
    assert.deepStrictEqual(await hook(call("CronList"), "tu2", { signal }), {})
  })

  describe("the folders a session reaches", () => {
    const asked = async (
      folders: ReadonlyArray<string>,
      tool: string,
      input: Record<string, unknown>,
      edits: ReadonlyArray<string> = [],
      mode = "default",
    ) => {
      const options = optionsOf(
        { ...request(), reach: Effect.succeed({ reads: folders, edits }) },
        {},
        closing,
        serve,
      )
      const matcher = options.hooks?.PreToolUse?.[0]
      const said = await matcher?.hooks[0]?.(
        {
          hook_event_name: "PreToolUse",
          tool_name: tool,
          tool_input: input,
          tool_use_id: "u1",
          session_id: "s1",
          transcript_path: "",
          cwd: "/tmp/somewhere",
          permission_mode: mode,
        },
        "u1",
        { signal: new AbortController().signal },
      )
      return said !== undefined &&
        "hookSpecificOutput" in said &&
        said.hookSpecificOutput?.hookEventName === "PreToolUse"
        ? said.hookSpecificOutput.permissionDecision
        : undefined
    }

    it("are never told to Claude Code, which would load what they hold", () => {
      const options = optionsOf(
        { ...request(), reach: Effect.succeed({ reads: ["/code/api"], edits: ["/code/api"] }) },
        {},
        closing,
        serve,
      )
      assert.notProperty(options, "additionalDirectories")
      assert.notProperty(options, "allowedTools")
      assert.notInclude(JSON.stringify(options), "/code/api")
    })

    it("lets a read inside them through, and leaves the rest to Claude Code", async () => {
      const root = mkdtempSync(join(tmpdir(), "daive-reads-"))
      try {
        const api = join(root, "api")
        const secret = join(root, "secret")
        const neighbour = join(root, "api-private")
        mkdirSync(join(api, "src"), { recursive: true })
        mkdirSync(secret)
        mkdirSync(neighbour)
        writeFileSync(join(api, "src", "a.ts"), "")
        writeFileSync(join(secret, "key"), "")
        writeFileSync(join(neighbour, "key"), "")
        symlinkSync(secret, join(api, "out"))
        const inside = join(api, "src", "a.ts")
        assert.strictEqual(await asked([api], "Read", { file_path: inside }), "allow")
        assert.strictEqual(await asked([api], "Grep", { pattern: "x", path: api }), "allow")
        assert.strictEqual(await asked([api], "Glob", { pattern: "**/*.ts", path: api }), "allow")

        for (const [tool, input] of [
          ["Read", { file_path: join(secret, "key") }],
          ["Read", { file_path: join(api, "..", "secret", "key") }],
          // A link of the folder leads nowhere else.
          ["Read", { file_path: join(api, "out", "key") }],
          ["Grep", { pattern: "x", path: join(api, "out") }],
          ["Glob", { pattern: "*", path: join(api, "out") }],
          // A folder whose name only starts like it.
          ["Read", { file_path: join(neighbour, "key") }],
          ["Grep", { pattern: "x", path: neighbour }],
          ["Glob", { pattern: "*", path: root }],
          ["Read", { file_path: join(api, "none.ts") }],
          ["Read", { file_path: "src/a.ts" }],
          ["Glob", { pattern: "../secret/*", path: api }],
          ["Glob", { pattern: "{src,..}/secret/*", path: api }],
          ["Glob", { pattern: "~/*", path: api }],
          ["Glob", { pattern: `${secret}/*`, path: api }],
          ["Glob", { pattern: "**/*" }],
          ["Grep", { pattern: "x" }],
          ["Bash", { command: `cat ${inside}` }],
          ["Write", { file_path: inside, content: "" }],
        ] as const) {
          assert.isUndefined(await asked([api], tool, input), `${tool} ${JSON.stringify(input)}`)
        }
        assert.isUndefined(await asked([], "Read", { file_path: inside }))
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    })

    it("lets an edit inside them through, new files too, and never one that lands elsewhere", async () => {
      const root = mkdtempSync(join(tmpdir(), "daive-edits-"))
      try {
        const made = join(root, "agents")
        const secret = join(root, "secret")
        mkdirSync(join(made, "one"), { recursive: true })
        mkdirSync(secret)
        writeFileSync(join(made, "a.json"), "{}")
        symlinkSync(secret, join(made, "out"))
        symlinkSync(join(root, "nowhere"), join(made, "dangling"))
        const edit = (tool: string, input: Record<string, unknown>, mode?: string) =>
          asked([], tool, input, [made, join(root, "later")], mode)
        const write = (path: string, mode?: string) => edit("Write", { file_path: path }, mode)
        assert.strictEqual(await write(join(made, "a.json")), "allow")
        assert.strictEqual(await write(join(made, "b.json")), "allow")
        assert.strictEqual(await write(join(made, "new", "deep", "c.ts")), "allow")
        assert.strictEqual(await edit("Edit", { file_path: join(made, "a.json") }), "allow")
        // The first file of a folder that is not there yet.
        assert.strictEqual(await write(join(root, "later", "first.json")), "allow")

        for (const path of [
          join(secret, "key"),
          join(made, "..", "secret", "key"),
          join(made, "out", "key"),
          join(made, "dangling"),
          join(root, "agents-private", "a.json"),
          join(made, ".types", "a.json"),
          join(made, "one", ".env"),
          made,
          "a.json",
        ]) {
          assert.isUndefined(await write(path), path)
        }
        assert.isUndefined(await write(join(made, "a.json"), "plan"))
        // To write somewhere is not to read there, nor to run anything.
        assert.isUndefined(await edit("Read", { file_path: join(made, "a.json") }))
        assert.isUndefined(await edit("Bash", { command: "ls" }))
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    })
  })

  describe("my actions as subagents", () => {
    const look = { label: "Rebase", description: "Rebases. Mark.", model: "opus", maxTurns: 40 }
    const gated = (gate: ConversationRequest["gate"]): ConversationRequest => ({
      ...request(),
      subagents: [{ key: "rebase", look }],
      gate,
    })
    const call = (agent?: string) => ({
      hook_event_name: "PreToolUse" as const,
      session_id: "s1",
      transcript_path: "/tmp/t.jsonl",
      cwd: "/repo",
      tool_name: "Agent",
      tool_input: { subagent_type: "rebase", prompt: "Rebase it." },
      tool_use_id: "tu1",
      ...(agent === undefined ? {} : { agent_id: agent }),
    })
    const signal = new AbortController().signal

    it("gives each definition neither a mode nor tools, and never the Agent tool", () => {
      assert.notProperty(optionsOf(request(), {}, closing, serve), "agents")
      const options = optionsOf(
        gated(() => Effect.succeed({ _tag: "NotOurs" })),
        {},
        closing,
        serve,
      )
      const rebase = options.agents?.rebase
      assert.isDefined(rebase)
      assert.notProperty(rebase, "permissionMode")
      assert.notProperty(rebase, "tools")
      assert.deepStrictEqual(rebase?.disallowedTools, ["Agent"])
      assert.deepStrictEqual(
        [rebase?.description, rebase?.model, rebase?.maxTurns],
        ["Rebases. Mark.", "opus", 40],
      )
      assert.include(rebase?.prompt ?? "", '"Rebase"')
    })

    it("gates every call of Agent with a hook that blocks when it fails, only with subagents", async () => {
      assert.notProperty(optionsOf({ ...request(), subagents: [] }, {}, closing, serve), "hooks")
      const seen: Array<unknown> = []
      const options = optionsOf(
        gated((given) =>
          Effect.sync(() => {
            seen.push(given)
            return { _tag: "Allow", input: { ...given.input, prompt: "<daive-agent>" } } as const
          }),
        ),
        {},
        closing,
        serve,
      )
      const [matcher] = options.hooks?.PreToolUse ?? []
      assert.deepStrictEqual(
        [matcher?.matcher, matcher?.onFailure, matcher?.timeout],
        ["Agent", "block", 30],
      )
      const [hook] = matcher?.hooks ?? []
      if (hook === undefined) return assert.fail("no hook")
      assert.deepStrictEqual(await hook(call("a1"), "tu1", { signal }), {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          updatedInput: { subagent_type: "rebase", prompt: "<daive-agent>" },
        },
      })
      assert.deepStrictEqual(seen, [
        {
          toolUse: "tu1",
          fromSubagent: true,
          input: { subagent_type: "rebase", prompt: "Rebase it." },
        },
      ])
    })

    it("denies the call when the gate dies, asks or lets Claude Code decide as it says", async () => {
      const hookOf = (gate: ConversationRequest["gate"]) => {
        const [matcher] = optionsOf(gated(gate), {}, closing, serve).hooks?.PreToolUse ?? []
        const [hook] = matcher?.hooks ?? []
        if (hook === undefined) throw new Error("no hook")
        return hook
      }
      assert.deepStrictEqual(await hookOf(() => Effect.die("boom"))(call(), "tu1", { signal }), {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason:
            "Daive could not prepare this agent, so nothing was started. Try again later.",
        },
      })
      assert.deepStrictEqual(
        await hookOf(() => Effect.succeed({ _tag: "Ask" }))(call(), "tu1", { signal }),
        { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" } },
      )
      assert.deepStrictEqual(
        await hookOf(() => Effect.succeed({ _tag: "NotOurs" }))(call(), "tu1", { signal }),
        {},
      )
    })
  })
})
