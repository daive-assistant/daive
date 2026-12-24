import type {
  AssistantText,
  AssistantThinking,
  Effort,
  PastSession,
  PermissionDecision,
  PermissionMode,
  PermissionRequest,
  QuotaKind,
  QuotaWindow,
  SessionEvent,
  SessionResultSpec,
  SessionSlashCommand,
  ToolResult,
  ToolUse,
  TurnFinished,
} from "@daive/sdk/contracts"
import type { SubagentLook } from "@daive/sdk/server"
import { Context, type Effect, Schema, type Scope, type Stream } from "effect"
import type { TaskEvent } from "../domain/taskEvents.ts"

/**
 * The port to Claude Code: the real adapter is `adapters/ClaudeCodeSdk.ts`, the
 * only importer of the Claude Agent SDK; tests and the sandbox give a scripted one. Everything
 * else, the plugins too, reaches Claude through `Sessions`.
 */

/** Claude Code could not do what it was asked. `message` comes from outside: scrub it before showing it. */
export class ClaudeCodeError extends Schema.TaggedError<ClaudeCodeError>()("ClaudeCodeError", {
  message: Schema.String,
}) {}

/** A tool as a conversation gets it: bound to its session. */
export interface BoundTool {
  /** The model sees it as `mcp__daive__<name>`. */
  readonly name: string
  readonly description: string
  readonly parameters: Schema.Struct<Schema.Struct.Fields>
  /**
   * Gets the arguments as the model gave them; gives what the model reads back. `toolUseId`, the
   * id of Claude Code's `tool_use` when the adapter knows it: what the call took and logged goes
   * with its result. Interrupting it stops the handler: Claude Code cancels a call when its turn
   * is stopped or its process closed.
   */
  readonly call: (
    args: unknown,
    at?: { readonly toolUseId?: string | undefined },
  ) => Effect.Effect<unknown, { readonly message: string }>
}

/**
 * Nobody answered in time: Claude Code is told no and its turn stops at that call (the SDK's
 * `deny` with `interrupt`). The request stays, parked: answering it later resumes the session.
 */
export interface Parked {
  readonly _tag: "Parked"
}

export const PARKED: Parked = { _tag: "Parked" }

/**
 * My yes to a subagent's card: the call goes on with `input`, the task Daive rendered for it
 * (`updatedInput`), never the one Claude wrote.
 */
export interface AllowWith {
  readonly _tag: "AllowWith"
  readonly input: Readonly<Record<string, unknown>>
}

/** What a request gets back: the person's decision, or nothing yet (parked). */
export type AskOutcome = PermissionDecision | Parked | AllowWith

/** A call of Claude Code's `Agent` tool, as the gate sees it before Claude Code decides. */
export interface AgentCall {
  /** The id of its `tool_use`. */
  readonly toolUse: string
  /** A subagent made it (`agent_id`), not the session itself. */
  readonly fromSubagent: boolean
  readonly input: Readonly<Record<string, unknown>>
}

/**
 * What the gate says of a call of `Agent`: none of Daive's (Claude Code decides as usual), a card
 * (`ask`), refused with a reason Claude reads, or allowed with the input Daive rendered.
 */
export type AgentGate =
  | { readonly _tag: "NotOurs" }
  | { readonly _tag: "Ask" }
  | { readonly _tag: "Deny"; readonly reason: string }
  | { readonly _tag: "Allow"; readonly input: Readonly<Record<string, unknown>> }

/** An agent Claude Code knows in a process: its own, the project's, the person's, or Daive's. */
export interface KnownAgent {
  readonly name: string
  readonly description: string
}

/** Asks the person what Claude Code leaves to one; ends when the turn does. */
export type Ask = (request: PermissionRequest) => Effect.Effect<AskOutcome>

/** What a process of Claude Code is opened for. */
export interface ConversationRequest {
  readonly cwd: string
  readonly sessionId: string
  /** Whether Claude Code already has the session: resumed if so, created with this id if not. */
  readonly resume: boolean
  readonly title?: string | undefined
  readonly model?: string | undefined
  readonly effort?: Effort | undefined
  /** Turns of one answer before Claude Code stops. */
  readonly maxTurns?: number | undefined
  /** Its answers end with a declared result of this shape (`StructuredOutput`). */
  readonly result?: SessionResultSpec | undefined
  readonly permissionMode: PermissionMode
  readonly instructions?: string | undefined
  /**
   * The action of the run that opened it, `<kind>:<name>` (`agent:fix-ci`): a scripted Claude Code
   * plays the conversation made for it. The real one ignores it.
   */
  readonly action?: string | undefined
  /**
   * Who opened it, when a plugin did (`SessionSpec.origin`): a scripted Claude Code plays the
   * conversation made for it. The real one ignores it.
   */
  readonly origin?: { readonly plugin: string; readonly kind: string } | undefined
  readonly tools: ReadonlyArray<BoundTool>
  /**
   * Claude Code's own tools it may use (`SessionSpec.builtinTools`): none when empty, all of them
   * when absent.
   */
  readonly builtinTools?: ReadonlyArray<string> | undefined
  /** Claude Code's own tools it must not use (`SessionSpec.disallowedTools`). */
  readonly disallowedTools?: ReadonlyArray<string> | undefined
  /**
   * Claude Code's own tools Daive does better (`SessionRules.redirect`): a call of one is refused
   * when Claude makes it, and Claude reads `reason`. Each tool is in one of them at most.
   */
  readonly redirects?:
    | ReadonlyArray<{ readonly tools: ReadonlyArray<string>; readonly reason: string }>
    | undefined
  /** Claude Code plugin folders: those the active plugins ship. */
  readonly plugins: ReadonlyArray<string>
  /**
   * None of my Claude Code settings, nor claude.ai's connectors (`SessionSpec.isolated`): only the
   * tools and plugin folders of this request. Otherwise the process reads the Claude Code
   * configuration of the folder it runs in (user, project and local settings), as the CLI does.
   */
  readonly isolated?: boolean | undefined
  /**
   * The checkout whose project configuration the process runs (hooks, permissions, `.mcp.json`,
   * the `.claude` folder): its workspace's own folder when `cwd` is a worktree, so that what the
   * branch checked out there carries (someone else's merge request) never runs. Absent: `cwd`'s.
   */
  readonly configRoot?: string | undefined
  /**
   * Variables of the worktree it runs in, beside those of the process (`DAIVE_PORT`, what its
   * workspace's recipe adds): never a name the process's own allow-list holds.
   */
  readonly env?: Readonly<Record<string, string>> | undefined
  /**
   * Stopping a turn stops only it and what it waits on in the foreground: the tasks of the
   * background go on (`perTaskStopAffordance` of Claude Code). Absent: they stop with it.
   */
  readonly perTaskStopAffordance?: boolean | undefined
  readonly ask: Ask
  /**
   * The folders it reads and edits beside its own, asked at each call of one of Claude Code's tools
   * that read or edit a file: a call inside one of them goes on without a card, my own deny and ask
   * rules first; no edit does in the mode `plan`. Claude Code is told of none of them, so nothing
   * of theirs is loaded. Absent: every call is Claude Code's to decide.
   */
  readonly reach?:
    | Effect.Effect<{
        readonly reads: ReadonlyArray<string>
        readonly edits: ReadonlyArray<string>
      }>
    | undefined
  /**
   * Called once a call of Claude Code's own `Write`, `Edit` or `MultiEdit` wrote `file` (absolute),
   * before its result goes back to the model: a line the model reads with that result, or `null`
   * for none. Absent: nothing is called, nothing is added.
   */
  readonly afterWrite?:
    | ((file: string, toolUseId: string) => Effect.Effect<string | null>)
    | undefined
  /**
   * My actions Claude Code knows as subagents of this process, each under its key: none when
   * absent or empty. Their definitions carry neither a mode nor a list of tools.
   */
  readonly subagents?:
    | ReadonlyArray<{ readonly key: string; readonly look: SubagentLook }>
    | undefined
  /**
   * Called on every call of `Agent`, before Claude Code decides (a `PreToolUse` hook that blocks
   * when it fails). Given with `subagents` alone.
   */
  readonly gate?: ((call: AgentCall) => Effect.Effect<AgentGate>) | undefined
}

/** What can change while a process is open: from its next turn on. */
export interface ConversationOptions {
  /** `null`: Claude Code's default. */
  readonly model?: string | null | undefined
  readonly effort?: Effort | null | undefined
  readonly permissionMode?: PermissionMode | undefined
}

/** The process said it started, with the model it runs. */
export interface ConversationStarted {
  readonly _tag: "ConversationStarted"
  readonly model: string
}

/**
 * The block Claude is writing, whole so far (not a delta): resent as it grows, as often as the
 * process tells. `Sessions` keeps the latest and lets at most 10 a second through.
 */
export interface ConversationDraft {
  readonly _tag: "ConversationDraft"
  readonly block: "text" | "thinking"
  readonly text: string
}

/** What Claude declared at the end of an answer, for a session opened with `result`; undecoded. */
export interface StructuredOutput {
  readonly _tag: "StructuredOutput"
  readonly value: unknown
}

/** What a call of the model of the main conversation was sent and wrote back, in tokens. */
export interface ContextMeasured {
  readonly _tag: "ContextMeasured"
  readonly model: string
  readonly inputTokens: number
  readonly cacheCreationTokens: number
  readonly cacheReadTokens: number
  readonly outputTokens: number
}

/** A model a turn called and the size of its context window. */
export interface ModelWindow {
  /** The model as Claude Code names it (`claude-opus-5-5[1m]`). */
  readonly model: string
  /** Its canonical id (`claude-opus-5-5`), when Claude Code tells it. */
  readonly canonical: string | null
  readonly tokens: number
}

/** The context windows of the models a turn called, at its end. */
export interface ContextWindows {
  readonly _tag: "ContextWindows"
  readonly windows: ReadonlyArray<ModelWindow>
}

/** The whole list of slash commands of the process, when it opens and on every change. */
export interface SlashCommandsChanged {
  readonly _tag: "SlashCommandsChanged"
  readonly slashCommands: ReadonlyArray<SessionSlashCommand>
}

/**
 * Claude Code refused the turn for want of quota. Told right before the `TurnFinished` in error of
 * that same turn: the core waits for the reset instead of failing it.
 */
export interface TurnRefused {
  readonly _tag: "TurnRefused"
  readonly window: QuotaKind
  /** `Opus`, `Sonnet` for a model's week; `null` otherwise. */
  readonly model: string | null
  /** Epoch ms; `null` when Claude Code gave no time, or not one. */
  readonly resetsAt: number | null
}

export type {
  CallAnswered,
  Compacted,
  Compacting,
  Retrying,
  RunningTask,
  Settled,
  TaskAnswered,
  TaskCalled,
  TaskChanged,
  TaskEvent,
  TaskProgressed,
  TaskReported,
  TaskRetrying,
  TaskStarted,
  TasksRunning,
  TaskUsage,
} from "../domain/taskEvents.ts"

/** What a command printed, the end of it, as Claude Code or the file of its report holds it. */
export interface TaskOutputRead {
  /** As printed: escape sequences included; Daive cleans it. */
  readonly output: string
  /** The size of all it printed, when known. */
  readonly totalBytes: number | null
  /** `output` is only the end of a longer one. */
  readonly truncated: boolean
}

/** What a process tells of its conversation. */
export type ConversationEvent =
  | ConversationStarted
  | SlashCommandsChanged
  | TaskEvent
  | ConversationDraft
  | ContextMeasured
  | ContextWindows
  | AssistantText
  | AssistantThinking
  | ToolUse
  | ToolResult
  | StructuredOutput
  | TurnRefused
  | TurnFinished

/**
 * A conversation with a process of Claude Code, open until its scope closes, which closes the
 * process at once.
 */
export interface Conversation {
  /**
   * What the process does, until it exits: each turn ends with `TurnFinished`, a turn Claude Code
   * starts by itself too. Read once.
   */
  readonly events: Stream.Stream<ConversationEvent, ClaudeCodeError>
  /** Sends a message, which the process answers once it answered those before it. */
  readonly send: (text: string) => Effect.Effect<void>
  /** Ends the turn under way; the process stays. */
  readonly interrupt: Effect.Effect<void, ClaudeCodeError>
  /** Stops the task `task` of the process, and what it started. */
  readonly stopTask: (task: string) => Effect.Effect<void, ClaudeCodeError>
  /**
   * Sends what the call `toolUse` runs in the foreground to the background: its call answers and
   * the turn goes on. `false` when Claude Code did not.
   */
  readonly background: (toolUse: string) => Effect.Effect<boolean, ClaudeCodeError>
  /**
   * The end of what the command `task` (a shell or a monitor) printed, as the process gives it
   * while it runs and after. `null`: the process does not give it (the method is missing, answers
   * unreadably, or keeps nothing of that task).
   */
  readonly taskOutput: (task: string) => Effect.Effect<TaskOutputRead | null, ClaudeCodeError>
  /**
   * Changes model, effort or mode, from the next turn on. Gives the mode now in effect when one
   * was asked, which Claude Code may keep from the one asked (a model without auto mode).
   */
  readonly configure: (
    options: ConversationOptions,
  ) => Effect.Effect<PermissionMode | undefined, ClaudeCodeError>
  /**
   * The agents the process knows, as Claude Code lists them: which definition it runs under each
   * name, Daive's or another of the same name.
   */
  readonly agents: Effect.Effect<ReadonlyArray<KnownAgent>, ClaudeCodeError>
}

/** Gateway to the local Claude Code installation. */
export class ClaudeCode extends Context.Service<
  ClaudeCode,
  {
    /** Starts a process of Claude Code for a conversation, closed with the scope. */
    readonly open: (
      request: ConversationRequest,
    ) => Effect.Effect<Conversation, ClaudeCodeError, Scope.Scope>
    /** The most recently modified sessions Claude Code keeps, across every project. */
    readonly pastSessions: (
      limit: number,
    ) => Effect.Effect<ReadonlyArray<PastSession>, ClaudeCodeError>
    /** The session `id` as Claude Code keeps it, `null` when it has none. */
    readonly pastSession: (id: string) => Effect.Effect<PastSession | null, ClaudeCodeError>
    /**
     * The windows of my Claude plan's limits, as `/usage` measures them: the session's, the week's,
     * then each model's week. None when they do not apply, e.g. with an API key.
     */
    readonly quota: Effect.Effect<ReadonlyArray<QuotaWindow>, ClaudeCodeError>
    /** The conversation Claude Code keeps of the session `id` that worked in `cwd`. */
    readonly transcript: (
      id: string,
      cwd: string,
    ) => Effect.Effect<ReadonlyArray<SessionEvent>, ClaudeCodeError>
    /**
     * What the subagent `task` of the session `session` that worked in `cwd` did, as Claude Code
     * keeps it beside the transcript: what Claude asked it (a `UserMessage`), then what it said
     * and called. `null`: it keeps nothing of it (yet).
     */
    readonly thread: (
      session: string,
      cwd: string,
      task: string,
    ) => Effect.Effect<ReadonlyArray<SessionEvent> | null, ClaudeCodeError>
    /**
     * The end of the file `path`, which the report of a task named for what it printed: read-only,
     * 8 kB at most, and only a plain file under the temporary folder or Claude Code's own, never a
     * link. `"refused"`: Daive does not read that path; `null`: nothing there (any more).
     */
    readonly outputFile: (
      path: string,
    ) => Effect.Effect<TaskOutputRead | "refused" | null, ClaudeCodeError>
    /**
     * Moves what Claude Code keeps of the session `id` that worked in `from` (its transcript) to
     * where it keeps the sessions of `to`, so that a process opened in `to` resumes it. Nothing
     * kept is no error.
     */
    readonly relocate: (
      id: string,
      from: string,
      to: string,
    ) => Effect.Effect<void, ClaudeCodeError>
  }
>()("@daive/core/server/sessions/ClaudeCode") {}
