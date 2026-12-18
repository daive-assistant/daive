import type {
  CanUseTool,
  ModelUsage,
  Options,
  PermissionResult,
  PermissionUpdate,
  SDKControlGetUsageResponse,
  SDKControlSetPermissionModeResponse,
  SDKMessage,
  SDKUserMessage,
  SlashCommand,
} from "@anthropic-ai/claude-agent-sdk"
import {
  AssistantText,
  AssistantThinking,
  type PermissionDecision,
  PermissionMode,
  PermissionRequest,
  QuotaWindow,
  resultJsonSchemaOf,
  TOOL_RESULT_LIMIT,
  ToolResult,
  ToolUse,
  TurnFinished,
  type TurnUsage,
  UserMessage,
} from "@daive/sdk/contracts"
import { Effect, Predicate, Schema } from "effect"
import { MODEL_TEXTS } from "../../platform/index.ts"
import { SESSION_MODEL_TEXTS } from "../domain/ModelTexts.ts"
import { resetTimeOf } from "../domain/pause.ts"
import type {
  Ask,
  AskOutcome,
  BoundTool,
  ContextMeasured,
  ConversationEvent,
  ConversationRequest,
  ModelWindow,
  SlashCommandsChanged,
  TurnRefused,
} from "../ports/ClaudeCode.ts"

/**
 * What Daive and Claude Code say to each other through the Agent SDK, translated both ways: the
 * messages of a process read as the conversation's events, the options of a process, a person's
 * decision as Claude Code takes it, the quota it tells. Pure, and it imports the SDK's types alone,
 * erased at run time: reading it never loads the SDK, which only `ClaudeCodeSdk.ts` does.
 */

/** The in-process MCP server of the plugins' tools: the model sees each as `mcp__daive__<name>`. */
export const TOOLS_SERVER = "daive"

const ASK_USER_QUESTION = "AskUserQuestion"

/** The blocks of a message of the API, a text alone read as one text block. */
const blocksOf = (message: unknown): ReadonlyArray<Readonly<Record<string, unknown>>> => {
  if (!Predicate.isObject(message) || !("content" in message)) return []
  const { content } = message
  if (typeof content === "string") return [{ type: "text", text: content }]
  return Array.isArray(content) ? content.filter(Predicate.isObject) : []
}

/** The text of what a tool returned: its text blocks, one after the other. */
const resultTextOf = (content: unknown): string => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .flatMap((block: unknown) =>
      Predicate.isObject(block) && "text" in block && typeof block.text === "string"
        ? [block.text]
        : [],
    )
    .join("\n")
}

/** What Claude thought, wrote and called in `message`, an assistant's. */
export const assistantEvents = (
  message: unknown,
): ReadonlyArray<AssistantText | AssistantThinking | ToolUse> =>
  blocksOf(message).flatMap((block): ReadonlyArray<AssistantText | AssistantThinking | ToolUse> => {
    if (block.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
      return [new AssistantText({ text: block.text })]
    }
    if (
      block.type === "thinking" &&
      typeof block.thinking === "string" &&
      block.thinking.trim() !== ""
    ) {
      return [new AssistantThinking({ text: block.thinking })]
    }
    if (
      block.type === "tool_use" &&
      typeof block.id === "string" &&
      typeof block.name === "string"
    ) {
      return [new ToolUse({ id: block.id, tool: block.name, input: block.input })]
    }
    return []
  })

/**
 * What `message`, a user's, holds: what its tools returned, and, with `texts`, what the person
 * wrote. A live process is not asked for the texts: Daive wrote them itself.
 */
const userBlocks = <Texts extends boolean>(
  message: unknown,
  texts: Texts,
): ReadonlyArray<ToolResult | (Texts extends true ? UserMessage : never)> =>
  blocksOf(message).flatMap((block): ReadonlyArray<ToolResult | UserMessage> => {
    if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
      return [
        new ToolResult({
          id: block.tool_use_id,
          isError: block.is_error === true,
          text: resultTextOf(block.content).slice(0, TOOL_RESULT_LIMIT),
        }),
      ]
    }
    if (texts && block.type === "text" && typeof block.text === "string") {
      return [new UserMessage({ text: block.text })]
    }
    return []
  }) as ReadonlyArray<ToolResult | (Texts extends true ? UserMessage : never)>

/** What the tools called in a conversation returned, as `message`, a user's, holds it. */
export const toolResults = (message: unknown): ReadonlyArray<ToolResult> =>
  userBlocks(message, false)

/** What the person wrote and what the tools returned in `message`, a user's of a transcript. */
export const userEvents = (message: unknown): ReadonlyArray<UserMessage | ToolResult> =>
  userBlocks(message, true)

/**
 * The blocks Claude is writing, from the streamed events of a process (`includePartialMessages`):
 * each delta adds to its block, and the block so far is a draft. Only Claude's own blocks, not a
 * subagent's.
 */
export class DraftBlocks {
  readonly #blocks = new Map<number, { readonly block: "text" | "thinking"; text: string }>()

  /** The draft `event` (a `stream_event`'s) makes, if it makes one. */
  next(event: unknown): ConversationEvent | null {
    if (!Predicate.isObject(event)) return null
    const index = typeof event.index === "number" ? event.index : -1
    switch (event.type) {
      case "message_start":
        this.#blocks.clear()
        return null
      case "content_block_start": {
        const block = Predicate.isObject(event.content_block) ? event.content_block.type : null
        if (block === "text" || block === "thinking") this.#blocks.set(index, { block, text: "" })
        return null
      }
      case "content_block_delta": {
        const open = this.#blocks.get(index)
        const delta = event.delta
        if (open === undefined || !Predicate.isObject(delta)) return null
        const added =
          delta.type === "text_delta" && typeof delta.text === "string"
            ? delta.text
            : delta.type === "thinking_delta" && typeof delta.thinking === "string"
              ? delta.thinking
              : ""
        if (added === "") return null
        open.text += added
        return { _tag: "ConversationDraft", block: open.block, text: open.text }
      }
      case "content_block_stop":
        this.#blocks.delete(index)
        return null
      default:
        return null
    }
  }
}

/** A rate limit event as Claude Code sends it: only what a refusal reads of it. */
type RateLimitInfo = Extract<SDKMessage, { readonly type: "rate_limit_event" }>["rate_limit_info"]

/**
 * What a process tells of a refusal for want of quota, kept for the turn that ends with an error:
 * a `rate_limit_event` that was `rejected`, and an `assistant` message whose `error` is
 * `rate_limit`. Either is enough to read that turn's end as a refusal; a turn that ends well, after
 * a `rejected` (the extra usage took over), is none.
 */
export class RefusalSignals {
  #rejected: RateLimitInfo | null = null
  #limited = false
  /** What the last end that was a refusal was told: the rate limit's status and type. */
  told: { readonly status: string | null; readonly rateLimitType: string | null } | null = null

  rejected(info: RateLimitInfo): void {
    if (info.status === "rejected") this.#rejected = info
  }

  limited(): void {
    this.#limited = true
  }

  /** The end of a turn: its refusal, if `failed` and a signal was told; the signals start over. */
  end(failed: boolean): TurnRefused | null {
    const rejected = this.#rejected
    const limited = this.#limited
    this.#rejected = null
    this.#limited = false
    this.told = null
    if (!failed || (rejected === null && !limited)) return null
    this.told = { status: rejected?.status ?? null, rateLimitType: rejected?.rateLimitType ?? null }
    if (rejected === null)
      return { _tag: "TurnRefused", window: "session", model: null, resetsAt: null }
    const type = rejected.rateLimitType
    // The time of the extra usage's own limits is not the plan's.
    const ignored = type === "overage" || rejected.errorCode === "credits_required"
    return {
      _tag: "TurnRefused",
      window:
        type === "seven_day"
          ? "week"
          : type === "seven_day_opus" || type === "seven_day_sonnet"
            ? "model"
            : "session",
      model: type === "seven_day_opus" ? "Opus" : type === "seven_day_sonnet" ? "Sonnet" : null,
      resetsAt: ignored ? null : resetTimeOf(rejected.resetsAt),
    }
  }
}

/**
 * The journal's line of a refusal, read once when the first real limit is hit: the type, status,
 * time and subtype of what Claude Code sent, never a text.
 */
export const refusalLineOf = (
  sent: SDKMessage,
  refusals: RefusalSignals,
  events: ReadonlyArray<ConversationEvent>,
): Readonly<Record<string, string | number | null>> | null => {
  if (sent.type !== "result") return null
  const refused = events.find((event) => event._tag === "TurnRefused")
  if (refused?._tag !== "TurnRefused") return null
  return {
    window: refused.window,
    model: refused.model,
    resetsAt: refused.resetsAt,
    subtype: sent.subtype,
    status: refusals.told?.status ?? null,
    rateLimitType: refusals.told?.rateLimitType ?? null,
  }
}

const tokensOf = (usage: Readonly<Record<string, unknown>>, key: string): number => {
  const value = usage[key]
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

/** What a message of the model tells of the context it was sent, `null` when it tells nothing. */
export const contextOf = (message: unknown): ContextMeasured | null => {
  if (!Predicate.isObject(message) || !Predicate.isObject(message.usage)) return null
  if (typeof message.model !== "string") return null
  const usage = message.usage
  return {
    _tag: "ContextMeasured",
    model: message.model,
    inputTokens: tokensOf(usage, "input_tokens"),
    cacheCreationTokens: tokensOf(usage, "cache_creation_input_tokens"),
    cacheReadTokens: tokensOf(usage, "cache_read_input_tokens"),
    outputTokens: tokensOf(usage, "output_tokens"),
  }
}

/** The context windows of the models of `modelUsage`, those that tell one. */
export const windowsOf = (
  modelUsage: Readonly<Record<string, ModelUsage>> | undefined,
): ReadonlyArray<ModelWindow> =>
  Object.entries(modelUsage ?? {}).flatMap(([model, usage]) =>
    usage.contextWindow > 0
      ? [{ model, canonical: usage.canonicalModel ?? null, tokens: usage.contextWindow }]
      : [],
  )

/** The slash commands of a process as Claude Code lists them, for the core. */
export const slashCommandsOf = (commands: ReadonlyArray<SlashCommand>): SlashCommandsChanged => ({
  _tag: "SlashCommandsChanged",
  slashCommands: commands.map((command) => ({
    name: command.name,
    description: command.description,
    argumentHint: command.argumentHint.trim() === "" ? null : command.argumentHint,
    builtin: command.builtin === true,
  })),
})

/** The running totals per model of a result, as `TurnFinished.usage` holds them. */
export const usageOf = (
  modelUsage: Readonly<Record<string, ModelUsage>> | undefined,
): TurnUsage => ({
  models: Object.fromEntries(
    Object.entries(modelUsage ?? {}).map(([model, usage]) => [
      model,
      {
        // An older Claude Code may leave a count out: missing, it counts nothing.
        input: usage.inputTokens ?? 0,
        output: usage.outputTokens ?? 0,
        cacheRead: usage.cacheReadInputTokens ?? 0,
        cacheWrite: usage.cacheCreationInputTokens ?? 0,
        webSearches: usage.webSearchRequests ?? 0,
        costUsd: usage.costUSD ?? 0,
      },
    ]),
  ),
})

/**
 * What `sent`, a message of a process, tells of its conversation. What a subagent does stays
 * out: the conversation shows the call of the subagent and what it returned.
 */
export const eventsOf = (
  sent: SDKMessage,
  drafts: DraftBlocks = new DraftBlocks(),
  refusals: RefusalSignals = new RefusalSignals(),
): ReadonlyArray<ConversationEvent> => {
  switch (sent.type) {
    case "system":
      if (sent.subtype === "init") return [{ _tag: "ConversationStarted", model: sent.model }]
      // Every task that runs in the background now, after a change: those that are no activity
      // (Claude Code's own watchers) left out.
      if (sent.subtype === "background_tasks_changed") {
        return [
          {
            _tag: "BackgroundTasksChanged",
            count: sent.tasks.filter((task) => task.ambient !== true).length,
          },
        ]
      }
      // The whole list again, after a change (a skill found as Claude works).
      return sent.subtype === "commands_changed" ? [slashCommandsOf(sent.commands)] : []
    case "stream_event": {
      if (sent.parent_tool_use_id !== null) return []
      const draft = drafts.next(sent.event)
      return draft === null ? [] : [draft]
    }
    case "rate_limit_event":
      refusals.rejected(sent.rate_limit_info)
      return []
    case "assistant": {
      if (sent.parent_tool_use_id !== null) return []
      // Made by Claude Code to say the limit was reached: not what Claude answered, so not in the
      // conversation (a script would read that sentence as the answer).
      if (sent.error === "rate_limit") {
        refusals.limited()
        return []
      }
      const context = contextOf(sent.message)
      return [...(context === null ? [] : [context]), ...assistantEvents(sent.message)]
    }
    case "user":
      return sent.parent_tool_use_id === null ? toolResults(sent.message) : []
    case "result": {
      const failed =
        sent.subtype === "success"
          ? sent.is_error
          : sent.subtype !== "error_max_turns" && sent.subtype !== "error_max_budget_usd"
      const refused = refusals.end(failed)
      return [
        { _tag: "ContextWindows", windows: windowsOf(sent.modelUsage) },
        ...(sent.subtype === "success" && sent.structured_output !== undefined
          ? [{ _tag: "StructuredOutput" as const, value: sent.structured_output }]
          : []),
        ...(refused === null ? [] : [refused]),
        new TurnFinished({
          error:
            sent.subtype === "success"
              ? sent.is_error
                ? sent.result
                : null
              : sent.errors.join("\n") || sent.subtype,
          costUsd: sent.total_cost_usd,
          reportedUsd: sent.total_cost_usd > 0 ? sent.total_cost_usd : null,
          usage: usageOf(sent.modelUsage),
          durationMs: sent.duration_ms,
          ...(sent.subtype === "error_max_turns" ? { limit: "turns" as const } : {}),
        }),
      ]
    }
    default:
      return []
  }
}

/** A message of the person, as the SDK takes one of a prompt that stays open. */
export const userMessageOf = (text: string): SDKUserMessage => ({
  type: "user",
  session_id: "",
  message: { role: "user", content: [{ type: "text", text }] },
  parent_tool_use_id: null,
})

/**
 * What "Always allow" would allow, as Claude Code suggests it: its rules, `Bash(npm test:*)`,
 * or a tool's name alone.
 */
export const grantsOf = (suggestions: ReadonlyArray<PermissionUpdate>): ReadonlyArray<string> =>
  suggestions.flatMap((suggestion) =>
    suggestion.type === "addRules" && suggestion.behavior === "allow"
      ? suggestion.rules.map((rule) =>
          rule.ruleContent === undefined ? rule.toolName : `${rule.toolName}(${rule.ruleContent})`,
        )
      : [],
  )

/**
 * What Claude Code is told of the person's `decision` on a call with `input`. Their answers to
 * its questions go the way `AskUserQuestion` reads them, in its input. "Always" allows what
 * Claude Code suggested, for this session only: never written to a settings file. A request
 * that parked stops the turn at that call.
 */
export const permissionResultOf = (
  outcome: AskOutcome,
  input: Record<string, unknown>,
  suggestions: ReadonlyArray<PermissionUpdate> = [],
): PermissionResult => {
  switch (outcome._tag) {
    case "Allow": {
      const always =
        outcome.always === true
          ? suggestions.flatMap(
              (suggestion): ReadonlyArray<PermissionUpdate> =>
                suggestion.type === "addRules" && suggestion.behavior === "allow"
                  ? [{ ...suggestion, destination: "session" }]
                  : [],
            )
          : []
      return {
        behavior: "allow",
        updatedInput: input,
        ...(always.length === 0 ? {} : { updatedPermissions: always }),
      }
    }
    case "Answer":
      return { behavior: "allow", updatedInput: { ...input, answers: { ...outcome.answers } } }
    case "Deny":
      return { behavior: "deny", message: outcome.reason || SESSION_MODEL_TEXTS.denied }
    case "Parked":
      return { behavior: "deny", message: SESSION_MODEL_TEXTS.parked, interrupt: true }
  }
}

/** What Claude is told when its turn ended before the person answered. */
const UNANSWERED: PermissionDecision = { _tag: "Deny", reason: MODEL_TEXTS.unanswered }

/**
 * The `canUseTool` of a conversation: Claude Code calls it for what its permission mode leaves
 * to a person, and `ask` asks them. Closing the conversation ends what is asked.
 */
const approverOf =
  (ask: Ask, closing: AbortSignal): CanUseTool =>
  async (tool, input, options) => {
    const suggestions = options.suggestions ?? []
    const request = new PermissionRequest({
      id: options.toolUseID,
      tool,
      input,
      title: options.title ?? null,
      reason: tool === ASK_USER_QUESTION ? null : (options.decisionReason ?? null),
      preview: null,
      grants: [...grantsOf(suggestions)],
    })
    const outcome = await Effect.runPromise(ask(request), {
      signal: AbortSignal.any([options.signal, closing]),
    }).catch((): AskOutcome => UNANSWERED)
    return permissionResultOf(outcome, input, suggestions)
  }

/** What a tool of Daive answers Claude Code: one text, marked when it is a failure. */
type ToolText = {
  content: Array<{ type: "text"; text: string }>
  isError?: boolean
}

const toolText = (text: string, isError: boolean): ToolText => ({
  content: [{ type: "text", text }],
  ...(isError ? { isError } : {}),
})

/** The id of Claude Code's `tool_use` a call answers, as its MCP request's `_meta` gives it. */
export const toolUseIdOf = (extra: unknown): string | undefined => {
  const meta = Predicate.hasProperty(extra, "_meta") ? extra._meta : undefined
  const id = Predicate.hasProperty(meta, TOOL_USE_ID_META) ? meta[TOOL_USE_ID_META] : undefined
  return typeof id === "string" ? id : undefined
}

/** Where Claude Code 2.1.334 puts the id of the `tool_use` in a call of an MCP tool. */
const TOOL_USE_ID_META = "claudecode/toolUseId"

/** The signal Claude Code aborts a call with, when its turn is stopped or its process closed. */
const signalOf = (extra: unknown): AbortSignal | undefined => {
  const signal = Predicate.hasProperty(extra, "signal") ? extra.signal : undefined
  return signal instanceof AbortSignal ? signal : undefined
}

/**
 * How `tool` answers a call of the SDK. It never throws at the SDK: a failure too is an answer.
 * Claude Code cancels the call when the turn is stopped or the process closed: its signal
 * interrupts the handler, whose scopes close (a Tool's process is killed).
 */
export const toolAnswerOf =
  (tool: BoundTool) =>
  (args: unknown, extra: unknown): Promise<ToolText> => {
    const signal = signalOf(extra)
    return Effect.runPromise(
      tool.call(args, { toolUseId: toolUseIdOf(extra) }).pipe(
        Effect.map((result) => toolText(JSON.stringify(result) ?? "null", false)),
        Effect.catchCause((cause) => {
          const [failure] = cause.reasons
          const error: unknown =
            failure === undefined ? cause : "error" in failure ? failure.error : failure
          return Effect.succeed(
            toolText(
              Predicate.hasProperty(error, "message") && typeof error.message === "string"
                ? error.message
                : String(error),
              true,
            ),
          )
        }),
      ),
      signal === undefined ? undefined : { signal },
      // Cancelled: Claude Code no longer waits for this answer.
    ).catch(() => toolText(SESSION_MODEL_TEXTS.cancelled, true))
  }

/**
 * The server of Daive's tools in a process, as the Agent SDK serves `tools` (`ClaudeCodeSdk.ts`):
 * given, so that what the options say is read without the SDK.
 */
export type ToolsServer = (
  tools: ReadonlyArray<BoundTool>,
) => NonNullable<Options["mcpServers"]>[string]

/**
 * The options that give a conversation `tools`, none without them: the server of Daive's tools,
 * and a rule allowing each, which is the plugin's to give.
 */
const toolOptions = (tools: ReadonlyArray<BoundTool>, serve: ToolsServer) =>
  tools.length === 0
    ? {}
    : ({
        mcpServers: { [TOOLS_SERVER]: serve(tools) },
        allowedTools: tools.map((tool) => `mcp__${TOOLS_SERVER}__${tool.name}`),
      } satisfies Options)

/**
 * The mode a process is in after `asked` was set: the one Claude Code answers, which may differ, or
 * `asked` when it names none, or one a session of Daive never runs in.
 */
export const modeInEffectOf = (
  answer: SDKControlSetPermissionModeResponse | undefined,
  asked: PermissionMode,
): PermissionMode => {
  const mode = answer?.mode
  return mode !== undefined && Schema.is(PermissionMode)(mode) ? mode : asked
}

/**
 * The options of the process `request` asks for. No `settingSources`: every setting, as the CLI,
 * so a session reads the Claude Code configuration of the project it runs in (user, project and
 * local settings), taken from `configRoot` in a worktree; an isolated one reads none, and no
 * claude.ai connector (`SessionSpec.isolated`).
 */
export const optionsOf = (
  request: ConversationRequest,
  env: Readonly<Record<string, string>>,
  closing: AbortSignal,
  serve: ToolsServer,
): Options => ({
  cwd: request.cwd,
  env: {
    ...env,
    ...(request.isolated === true ? { ENABLE_CLAUDEAI_MCP_SERVERS: "false" } : {}),
  },
  ...(request.isolated === true ? { settingSources: [] } : {}),
  // Daive waits for the reset, and tells it: Claude Code does not wait on its own as well.
  settings: { autoContinueAtUsageLimit: false },
  ...(request.configRoot === undefined ? {} : { projectConfigRoot: request.configRoot }),
  ...(request.resume
    ? { resume: request.sessionId }
    : {
        sessionId: request.sessionId,
        ...(request.title === undefined ? {} : { title: request.title }),
      }),
  ...(request.model === undefined ? {} : { model: request.model }),
  ...(request.effort === undefined ? {} : { effort: request.effort }),
  ...(request.maxTurns === undefined ? {} : { maxTurns: request.maxTurns }),
  ...(request.result === undefined
    ? {}
    : {
        outputFormat: {
          type: "json_schema" as const,
          schema: resultJsonSchemaOf(request.result) as Record<string, unknown>,
        },
      }),
  // The block Claude writes, as it writes it: the drafts.
  includePartialMessages: true,
  permissionMode: request.permissionMode,
  canUseTool: approverOf(request.ask, closing),
  systemPrompt: {
    type: "preset",
    preset: "claude_code",
    ...(request.instructions === undefined ? {} : { append: request.instructions }),
  },
  ...toolOptions(request.tools, serve),
  // Claude Code's own tools, an allow list: `[]` is passed as `--tools=`, which opens none of
  // them; absent, Claude Code's default set.
  ...(request.builtinTools === undefined ? {} : { tools: [...request.builtinTools] }),
  ...(request.disallowedTools === undefined || request.disallowedTools.length === 0
    ? {}
    : { disallowedTools: [...request.disallowedTools] }),
  ...(request.plugins.length === 0
    ? {}
    : { plugins: request.plugins.map((path) => ({ type: "local" as const, path })) }),
})

/** A window as `/usage` answers it. */
type MeasuredWindow = { readonly utilization: number | null; readonly resets_at: string | null }

/**
 * The windows of my plan's limits in an answer of `/usage`, those it measured: the session's, the
 * week's, then each model's week. None when they do not apply, e.g. with an API key.
 */
export const quotaOf = (usage: SDKControlGetUsageResponse): ReadonlyArray<QuotaWindow> => {
  const limits = usage.rate_limits
  if (!usage.rate_limits_available || limits === null) return []
  const windowOf = (
    kind: QuotaWindow["kind"],
    model: string | null,
    measured: MeasuredWindow | null | undefined,
  ): ReadonlyArray<QuotaWindow> => {
    if (measured === null || measured === undefined || measured.utilization === null) return []
    const resetsAt = measured.resets_at === null ? Number.NaN : Date.parse(measured.resets_at)
    return [
      new QuotaWindow({
        kind,
        model,
        utilization: measured.utilization,
        resetsAt: Number.isNaN(resetsAt) ? null : resetsAt,
      }),
    ]
  }
  const scoped = limits.model_scoped ?? []
  const named = new Set(scoped.map((window) => window.display_name))
  return [
    ...windowOf("session", null, limits.five_hour),
    ...windowOf("week", null, limits.seven_day),
    ...scoped.flatMap((window) => windowOf("model", window.display_name, window)),
    // The windows of a model it names apart, unless it lists that model with the others.
    ...(named.has("Opus") ? [] : windowOf("model", "Opus", limits.seven_day_opus)),
    ...(named.has("Sonnet") ? [] : windowOf("model", "Sonnet", limits.seven_day_sonnet)),
  ]
}
