import { lstat, realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import type {
  CanUseTool,
  HookCallbackMatcher,
  HookInput,
  HookJSONOutput,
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
  type SessionEvent,
  SessionNotice,
  SessionsMessages,
  TOOL_RESULT_LIMIT,
  ToolResult,
  ToolUse,
  TurnFinished,
  type TurnUsage,
  UserMessage,
} from "@daive/sdk/contracts"
import { Effect, Predicate, Schema } from "effect"
import { isWithin, MODEL_TEXTS } from "../../platform/index.ts"
import { SESSION_MODEL_TEXTS, SUBAGENT_TEXTS } from "../domain/ModelTexts.ts"
import { resetTimeOf } from "../domain/pause.ts"
import { callTextOf } from "../domain/taskEvents.ts"
import type {
  AgentCall,
  AgentGate,
  Ask,
  AskOutcome,
  BoundTool,
  ContextMeasured,
  ConversationEvent,
  ConversationRequest,
  ModelWindow,
  Settled,
  SlashCommandsChanged,
  TaskAnswered,
  TaskCalled,
  TaskOutputRead,
  TaskRetrying,
  TaskUsage,
  TurnRefused,
} from "../ports/ClaudeCode.ts"
import { EDITING_TOOLS } from "../ports/SessionReach.ts"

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
 * What a message of a transcript (`getSessionMessages`) is in the conversation: Claude's, or what
 * the person wrote and the tools returned. Two of the user's are none of mine, which Claude Code
 * marks outside its types (read with care, and nothing changes when they are absent): a task's
 * report (`origin.kind` `task-notification`), told as a notice, and the summary of a compaction
 * (`isCompactSummary`), told as one too.
 */
export const transcriptEventsOf = (message: unknown): ReadonlyArray<SessionEvent> => {
  const record = looseOf(message)
  if (record.type === "assistant") return assistantEvents(record.message)
  if (record.type !== "user") return []
  if (looseOf(record.origin).kind === "task-notification") {
    return [new SessionNotice({ level: "info", text: SessionsMessages.text("taskReportedPast") })]
  }
  if (record.isCompactSummary === true) {
    return [new SessionNotice({ level: "info", text: SessionsMessages.text("compactedPlain") })]
  }
  return userEvents(record.message)
}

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

/*
 * What a process tells of its tasks, read with care: every field is looked at as it comes, never
 * trusted to the SDK's type, so that a future Claude Code that changes one makes no session mute.
 */

type Loose = Readonly<Record<string, unknown>>

const looseOf = (value: unknown): Loose => (Predicate.isObject(value) ? (value as Loose) : {})

const stringOf = (record: Loose, key: string): string | null => {
  const value = record[key]
  return typeof value === "string" ? value : null
}

const numberOf = (record: Loose, key: string): number | null => {
  const value = record[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

const booleanOf = (record: Loose, key: string): boolean | null => {
  const value = record[key]
  return typeof value === "boolean" ? value : null
}

/** What a task counted, when Claude Code tells all of it. */
const taskUsageOf = (value: unknown): TaskUsage | null => {
  const usage = looseOf(value)
  const tokens = numberOf(usage, "total_tokens")
  const tools = numberOf(usage, "tool_uses")
  const durationMs = numberOf(usage, "duration_ms")
  return tokens === null || tools === null || durationMs === null
    ? null
    : { tokens, tools, durationMs }
}

/** Housekeeping of Claude Code's own, no activity of the session. */
const hiddenOf = (record: Loose) => record.ambient === true || record.skip_transcript === true

/**
 * What `tool_use_result` says of a call that answered: a `Bash` or an `Agent` that went to the
 * background, one that ended, or nothing Daive can tell.
 */
export const settledOf = (result: unknown): Settled => {
  if (!Predicate.isObject(result)) return null
  const record = result as Loose
  if (record.status === "async_launched") return "background"
  if (
    typeof record.backgroundTaskId === "string" ||
    record.backgroundedByUser === true ||
    typeof record.timedOutAfterMs === "number"
  ) {
    return "background"
  }
  if (record.status === "completed") return "ended"
  // A `Bash` that ran to its end.
  if (typeof record.stdout === "string" && typeof record.interrupted === "boolean") return "ended"
  return null
}

/** The `tool_result` blocks of a message, with what its `tool_use_result` says of them. */
const answersOf = (sent: Loose) => {
  const results = blocksOf(sent.message).filter(
    (block) => block.type === "tool_result" && typeof block.tool_use_id === "string",
  )
  // One structured result for the whole message: it speaks of a lone call only.
  const lone = results.length === 1
  const result = looseOf(sent.tool_use_result)
  return results.map((block) => ({
    toolUse: block.tool_use_id as string,
    isError: block.is_error === true,
    settled: lone ? settledOf(sent.tool_use_result) : null,
    endsWithOwner: lone && result.backgroundEndsWithFinalResponse === true,
  }))
}

/** The subtypes of `system` that `eventsOf` reads; the others are journaled by the adapter. */
const READ_SUBTYPES: ReadonlySet<string> = new Set([
  "init",
  "commands_changed",
  "background_tasks_changed",
  "task_started",
  "task_progress",
  "task_updated",
  "task_notification",
  "status",
  "compact_boundary",
  "api_retry",
])

/** The types of message that `eventsOf` reads. */
const READ_TYPES: ReadonlySet<string> = new Set([
  "system",
  "stream_event",
  "rate_limit_event",
  "assistant",
  "user",
  "result",
  "tool_progress",
])

/**
 * The type of `sent`, `system/<subtype>` for a system message, when `eventsOf` does not read it:
 * what the adapter journals, once per process, without its content.
 */
export const unreadOf = (sent: SDKMessage): string | null => {
  const record = sent as unknown as Loose
  const type = stringOf(record, "type") ?? "?"
  if (!READ_TYPES.has(type)) return type
  if (type !== "system") return null
  const subtype = stringOf(record, "subtype") ?? "?"
  return READ_SUBTYPES.has(subtype) ? null : `system/${subtype}`
}

/** What a `system` message tells of the process's tasks and of what slows it down. */
const systemEventsOf = (
  record: Loose,
  subtype: string | null,
): ReadonlyArray<ConversationEvent> => {
  switch (subtype) {
    case "task_started": {
      const task = stringOf(record, "task_id")
      if (task === null) return []
      return [
        {
          _tag: "TaskStarted",
          task,
          run: stringOf(record, "run_id"),
          toolUse: stringOf(record, "tool_use_id"),
          parent: stringOf(record, "parent_task_id"),
          type: stringOf(record, "task_type"),
          agentType: stringOf(record, "subagent_type"),
          label: stringOf(record, "description") ?? "",
          workflow: stringOf(record, "workflow_name"),
          background: booleanOf(record, "is_backgrounded"),
          hidden: hiddenOf(record),
        },
      ]
    }
    case "task_progress": {
      const task = stringOf(record, "task_id")
      if (task === null) return []
      return [
        {
          _tag: "TaskProgressed",
          task,
          run: stringOf(record, "run_id"),
          label: stringOf(record, "description"),
          usage: taskUsageOf(record.usage),
          lastTool: stringOf(record, "last_tool_name"),
          summary: stringOf(record, "summary"),
        },
      ]
    }
    case "task_updated": {
      const task = stringOf(record, "task_id")
      if (task === null) return []
      const patch = looseOf(record.patch)
      return [
        {
          _tag: "TaskChanged",
          task,
          run: stringOf(record, "run_id"),
          status: stringOf(patch, "status"),
          label: stringOf(patch, "description"),
          endedAt: numberOf(patch, "end_time"),
          error: stringOf(patch, "error"),
          background: booleanOf(patch, "is_backgrounded"),
        },
      ]
    }
    case "task_notification": {
      const task = stringOf(record, "task_id")
      if (task === null) return []
      return [
        {
          _tag: "TaskReported",
          task,
          run: stringOf(record, "run_id"),
          toolUse: stringOf(record, "tool_use_id"),
          status: stringOf(record, "status") ?? "",
          restart: record.reason === "worker_restart",
          summary: stringOf(record, "summary"),
          outputFile: stringOf(record, "output_file"),
          usage: taskUsageOf(record.usage),
          durationMs: numberOf(record, "duration_ms"),
          hidden: hiddenOf(record),
        },
      ]
    }
    // Every task that runs in the background now, after a change: those that are no activity
    // (Claude Code's own watchers) left out.
    case "background_tasks_changed": {
      const tasks = Array.isArray(record.tasks) ? record.tasks : []
      return [
        {
          _tag: "TasksRunning",
          tasks: tasks.flatMap((value: unknown) => {
            const entry = looseOf(value)
            const task = stringOf(entry, "task_id")
            if (task === null || entry.ambient === true) return []
            return [
              {
                task,
                run: stringOf(entry, "run_id"),
                type: stringOf(entry, "task_type"),
                label: stringOf(entry, "description") ?? "",
                agentType: stringOf(entry, "subagent_type"),
                parent: stringOf(entry, "parent_task_id"),
              },
            ]
          }),
        },
      ]
    }
    case "status": {
      const error = stringOf(record, "compact_error")
      if (error !== null) return [{ _tag: "Compacting", on: false, error }]
      // A status that tells no state (a change of mode alone) changes nothing of it.
      if (record.status !== null && typeof record.status !== "string") return []
      return [{ _tag: "Compacting", on: record.status === "compacting", error: null }]
    }
    case "compact_boundary": {
      const metadata = looseOf(record.compact_metadata)
      return [
        {
          _tag: "Compacted",
          before: numberOf(metadata, "pre_tokens"),
          after: numberOf(metadata, "post_tokens"),
        },
      ]
    }
    case "api_retry": {
      const attempt = numberOf(record, "attempt")
      const of = numberOf(record, "max_retries")
      if (attempt === null || of === null) return []
      return [
        {
          _tag: "Retrying",
          attempt,
          of,
          inMs: numberOf(record, "retry_delay_ms") ?? 0,
          status: numberOf(record, "error_status"),
        },
      ]
    }
    default:
      return []
  }
}

/** The calls a subagent made, in `sent`, an `assistant` message with a parent. */
const subagentCallsOf = (record: Loose, parentToolUse: string): ReadonlyArray<TaskCalled> =>
  blocksOf(record.message).flatMap(
    (block): ReadonlyArray<TaskCalled> =>
      block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string"
        ? [
            {
              _tag: "TaskCalled",
              agentId: stringOf(record, "agent_id"),
              parentToolUse,
              toolUse: block.id,
              tool: block.name,
              command: callTextOf(block.name, block.input),
            },
          ]
        : [],
  )

/** A subagent's call to the API that fails and is tried again, in a `tool_progress`. */
const retryingOf = (record: Loose): ReadonlyArray<TaskRetrying> => {
  const retry = looseOf(record.subagent_retry)
  const agentId = stringOf(retry, "agent_id")
  const attempt = numberOf(retry, "attempt")
  const of = numberOf(retry, "max_retries")
  if (agentId === null || attempt === null || of === null) return []
  return [{ _tag: "TaskRetrying", agentId, attempt, of, status: numberOf(retry, "error_status") }]
}

/**
 * What `sent`, a message of a process, tells of its conversation. What a subagent does stays
 * out of the conversation: it is told as its task's calls (`TaskCalled`, `TaskAnswered`).
 */
export const eventsOf = (
  sent: SDKMessage,
  drafts: DraftBlocks = new DraftBlocks(),
  refusals: RefusalSignals = new RefusalSignals(),
): ReadonlyArray<ConversationEvent> => {
  const record = sent as unknown as Loose
  switch (sent.type) {
    case "system":
      if (sent.subtype === "init") return [{ _tag: "ConversationStarted", model: sent.model }]
      // The whole list again, after a change (a skill found as Claude works).
      if (sent.subtype === "commands_changed") return [slashCommandsOf(sent.commands)]
      return systemEventsOf(record, stringOf(record, "subtype"))
    case "tool_progress":
      return retryingOf(record)
    case "stream_event": {
      if (sent.parent_tool_use_id !== null) return []
      const draft = drafts.next(sent.event)
      return draft === null ? [] : [draft]
    }
    case "rate_limit_event":
      refusals.rejected(sent.rate_limit_info)
      return []
    case "assistant": {
      const parent = stringOf(record, "parent_tool_use_id")
      if (parent !== null) return subagentCallsOf(record, parent)
      // Made by Claude Code to say the limit was reached: not what Claude answered, so not in the
      // conversation (a script would read that sentence as the answer).
      if (sent.error === "rate_limit") {
        refusals.limited()
        return []
      }
      const context = contextOf(sent.message)
      return [...(context === null ? [] : [context]), ...assistantEvents(sent.message)]
    }
    case "user": {
      const parent = stringOf(record, "parent_tool_use_id")
      const answers = answersOf(record)
      if (parent !== null) {
        const agentId = stringOf(record, "agent_id")
        return answers.map(
          (answer): TaskAnswered => ({
            _tag: "TaskAnswered",
            agentId,
            parentToolUse: parent,
            ...answer,
          }),
        )
      }
      // Each result, then what it says of the task its call started.
      const results = toolResults(sent.message)
      return results.flatMap((result): ReadonlyArray<ConversationEvent> => {
        const answer = answers.find((one) => one.toolUse === result.id)
        return [
          result,
          { _tag: "CallAnswered", toolUse: result.id, settled: answer?.settled ?? null },
        ]
      })
    }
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
    case "AllowWith":
      return { behavior: "allow", updatedInput: { ...outcome.input } }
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
      // A subagent asks: the same card, which says who asks.
      ...(typeof options.agentID === "string" ? { task: options.agentID } : {}),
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

/** Claude Code's own tools that write a file, at `file_path` of their input. */
export const WRITING_TOOLS: ReadonlyArray<string> = ["Write", "Edit", "MultiEdit"]

/** The file a call of a writing tool wrote, absolute; `null` for any other call. */
export const writtenFileOf = (input: HookInput): string | null => {
  if (input.hook_event_name !== "PostToolUse" || !WRITING_TOOLS.includes(input.tool_name)) {
    return null
  }
  const args = input.tool_input
  const path = Predicate.hasProperty(args, "file_path") ? args.file_path : undefined
  if (typeof path !== "string" || path === "") return null
  return isAbsolute(path) ? path : resolve(input.cwd, path)
}

/**
 * The hooks of a conversation whose request has `afterWrite`: once a writing tool of Claude Code
 * wrote a file, what `afterWrite` says goes with the call's result, for the model
 * (`additionalContext`). Nothing without it. A hook never fails the call: what goes wrong adds
 * nothing.
 */
const hookOptions = (request: ConversationRequest, closing: AbortSignal) => {
  const afterWrite = request.afterWrite
  if (afterWrite === undefined) return {}
  const matcher: HookCallbackMatcher = {
    matcher: WRITING_TOOLS.join("|"),
    hooks: [
      async (input, toolUseId, options): Promise<HookJSONOutput> => {
        const file = writtenFileOf(input)
        const id = toolUseId ?? (input.hook_event_name === "PostToolUse" ? input.tool_use_id : "")
        if (file === null || id === "") return {}
        const line = await Effect.runPromise(afterWrite(file, id), {
          signal: AbortSignal.any([options.signal, closing]),
        }).catch(() => null)
        return line === null
          ? {}
          : { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: line } }
      },
    ],
  }
  return { hooks: { PostToolUse: [matcher] } } satisfies Options
}

/** The tool of Claude Code that starts a subagent: the gate's matcher. */
export const AGENT_TOOL = "Agent"

/**
 * The `PreToolUse` hook of the gate: what `gate` says of a call of `Agent`, as Claude Code takes
 * it. `NotOurs` decides nothing, `Ask` leaves it to `canUseTool`, `Deny` refuses with its reason,
 * `Allow` lets it through with the input Daive rendered. Whatever fails or dies in `gate` refuses
 * it: the gate closes when it fails.
 */
export const hookOf =
  (gate: (call: AgentCall) => Effect.Effect<AgentGate>, closing: AbortSignal) =>
  async (
    input: HookInput,
    toolUseId: string | undefined,
    options: { readonly signal: AbortSignal },
  ): Promise<HookJSONOutput> => {
    if (input.hook_event_name !== "PreToolUse") return {}
    const args = Predicate.isObject(input.tool_input)
      ? (input.tool_input as Readonly<Record<string, unknown>>)
      : {}
    const call: AgentCall = {
      toolUse: toolUseId ?? input.tool_use_id,
      fromSubagent: typeof input.agent_id === "string" && input.agent_id !== "",
      input: args,
    }
    const said = await Effect.runPromise(
      gate(call).pipe(
        Effect.catchCause(() =>
          Effect.succeed<AgentGate>({ _tag: "Deny", reason: SUBAGENT_TEXTS.failed }),
        ),
      ),
      { signal: AbortSignal.any([options.signal, closing]) },
    ).catch((): AgentGate => ({ _tag: "Deny", reason: SUBAGENT_TEXTS.failed }))
    switch (said._tag) {
      case "NotOurs":
        return {}
      case "Ask":
        return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" } }
      case "Deny":
        return {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: said.reason,
          },
        }
      case "Allow":
        return {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "allow",
            updatedInput: { ...said.input },
          },
        }
    }
  }

/** How long the gate may take on a call before Claude Code blocks it itself. */
export const GATE_TIMEOUT_SECONDS = 30

/**
 * The definitions of my actions as subagents of a conversation, each under its key: no mode and
 * no list of tools (it has its session's), never able to start another one. None without them.
 */
const agentsOf = (request: ConversationRequest) => {
  const subagents = request.subagents ?? []
  if (subagents.length === 0) return {}
  return {
    agents: Object.fromEntries(
      subagents.map(({ key, look }) => [
        key,
        {
          description: look.description,
          prompt: SUBAGENT_TEXTS.system(look.label),
          ...(look.model === undefined ? {} : { model: look.model }),
          ...(look.effort === undefined ? {} : { effort: look.effort }),
          ...(look.maxTurns === undefined ? {} : { maxTurns: look.maxTurns }),
          disallowedTools: [AGENT_TOOL],
        },
      ]),
    ),
  } satisfies Options
}

/**
 * The `PreToolUse` hook of a redirect: a call of one of `tools` is refused, and Claude reads
 * `reason`; any other call is left to the rest.
 */
export const redirectHookOf =
  (redirect: { readonly tools: ReadonlyArray<string>; readonly reason: string }) =>
  async (input: HookInput): Promise<HookJSONOutput> =>
    input.hook_event_name === "PreToolUse" && redirect.tools.includes(input.tool_name)
      ? {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: redirect.reason,
          },
        }
      : {}

/**
 * The matchers of the redirects of a conversation (`ConversationRequest.redirects`), one per
 * redirect: its tools, by name. None without one.
 */
const redirectMatchersOf = (request: ConversationRequest): ReadonlyArray<HookCallbackMatcher> =>
  (request.redirects ?? [])
    .filter((redirect) => redirect.tools.length > 0)
    .map((redirect) => ({
      matcher: redirect.tools.join("|"),
      hooks: [redirectHookOf(redirect)],
    }))

/** Claude Code's own tools that only read files, by path. */
const READING_TOOLS: ReadonlyArray<string> = ["Read", "Glob", "Grep"]

/** What a call of a reading tool reads, as an absolute path; `null` when it does not say so. */
const readPathOf = (tool: string, args: unknown): string | null => {
  const text = (name: string) => {
    const value = Predicate.hasProperty(args, name) ? args[name] : undefined
    return typeof value === "string" && value !== "" ? value : null
  }
  if (tool === "Glob") {
    // A pattern may name a folder of its own, whatever `path` says.
    const pattern = text("pattern")
    if (pattern === null || isAbsolute(pattern) || /^~|\.\./.test(pattern)) return null
  }
  const path = text(tool === "Read" ? "file_path" : "path")
  return path !== null && isAbsolute(path) ? path : null
}

/** What a call of an editing tool writes, as an absolute path; `null` when it does not say so. */
const editPathOf = (tool: string, args: unknown): string | null => {
  const name = tool === "NotebookEdit" ? "notebook_path" : "file_path"
  const path = Predicate.hasProperty(args, name) ? args[name] : undefined
  return typeof path === "string" && isAbsolute(path) ? path : null
}

/**
 * Where a write to `path` really lands, links followed: a file there, or a new one in the nearest
 * folder there is. A link that leads nowhere fails: a write would follow it where nobody looked.
 */
const landingOf = async (path: string): Promise<string> => {
  try {
    return await realpath(path)
  } catch (error) {
    const there = await lstat(path).then(
      () => true,
      () => false,
    )
    const parent = dirname(path)
    if (there || parent === path) throw error
    return join(await landingOf(parent), basename(path))
  }
}

/** Whether `inner`, inside `root`, is under a name that starts with a dot: a tool's, never mine. */
const isHidden = (inner: string, root: string): boolean =>
  relative(root, inner)
    .split(sep)
    .some((name) => name.startsWith("."))

/**
 * The `PreToolUse` hook of `ConversationRequest.reach`: a read or an edit inside one of its folders
 * goes on without a card, links followed on both sides; anything else is left to the rest, and so
 * is a call whose path cannot be told, an edit in plan mode, and one of a hidden file.
 */
export const reachHookOf =
  (
    reach: Effect.Effect<{
      readonly reads: ReadonlyArray<string>
      readonly edits: ReadonlyArray<string>
    }>,
    closing: AbortSignal,
  ) =>
  async (
    input: HookInput,
    _toolUseId: string | undefined,
    options: { readonly signal: AbortSignal },
  ): Promise<HookJSONOutput> => {
    if (input.hook_event_name !== "PreToolUse") return {}
    const reading = READING_TOOLS.includes(input.tool_name)
    const editing = EDITING_TOOLS.includes(input.tool_name) && input.permission_mode !== "plan"
    if (!reading && !editing) return {}
    const path = (reading ? readPathOf : editPathOf)(input.tool_name, input.tool_input)
    if (path === null) return {}
    try {
      const real = reading ? await realpath(path) : await landingOf(path)
      const { reads, edits } = await Effect.runPromise(reach, {
        signal: AbortSignal.any([options.signal, closing]),
      })
      for (const folder of reading ? reads : edits) {
        // A folder nothing was written in yet is not there: a first file makes it.
        const root = await (reading ? realpath(folder) : landingOf(folder)).catch(() => null)
        if (root === null || root === sep || !isWithin(real, root)) continue
        if (editing && (real === root || isHidden(real, root))) continue
        return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" } }
      }
    } catch {
      // No such file, or the session closes: Claude Code decides as usual.
    }
    return {}
  }

/**
 * The hooks of a conversation: what Daive did with a file Claude wrote (`afterWrite`), the
 * redirects of Claude Code's own tools, the folders it reaches beside its own, and the gate on
 * every call of `Agent` of one that has subagents, which blocks the call when it fails. No hook of any of them: no `hooks`.
 */
const hooksOf = (request: ConversationRequest, closing: AbortSignal) => {
  const written = hookOptions(request, closing)
  const gate = request.gate
  const gated = gate !== undefined && (request.subagents ?? []).length > 0
  const before: Array<HookCallbackMatcher> = [...redirectMatchersOf(request)]
  if (request.reach !== undefined) {
    before.push({
      matcher: [...READING_TOOLS, ...EDITING_TOOLS].join("|"),
      hooks: [reachHookOf(request.reach, closing)],
    })
  }
  if (gated) {
    before.push({
      matcher: AGENT_TOOL,
      hooks: [hookOf(gate, closing)],
      onFailure: "block",
      timeout: GATE_TIMEOUT_SECONDS,
    })
  }
  if (before.length === 0) return written
  return {
    hooks: { ...("hooks" in written ? written.hooks : {}), PreToolUse: before },
  } satisfies Options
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
    ...request.env,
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
  ...(request.perTaskStopAffordance === true ? { perTaskStopAffordance: true } : {}),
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
  ...hooksOf(request, closing),
  ...agentsOf(request),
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

/**
 * What the process's `getTaskOutput` answers (`get_task_output`, in `sdk.mjs` and not in its
 * types): the end of what a command printed. Read with care; `null` when it is not that shape.
 */
const HiddenTaskOutput = Schema.Struct({
  output: Schema.String,
  total_bytes: Schema.optionalKey(Schema.Number),
  truncated: Schema.optionalKey(Schema.Boolean),
})

export const taskOutputOf = (answer: unknown): TaskOutputRead | null => {
  const read = Schema.decodeUnknownOption(HiddenTaskOutput)(answer)
  if (read._tag === "None") return null
  return {
    output: read.value.output,
    totalBytes: read.value.total_bytes ?? null,
    truncated: read.value.truncated ?? false,
  }
}
