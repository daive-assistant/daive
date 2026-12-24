/**
 * The sessions context: the sessions of Claude Code this Daive holds, the tools given to them, and
 * the port to Claude Code. The real adapter (`adapters/ClaudeCodeSdk.ts`) is never handed on from
 * here: one file composes it, for the real entry alone. The scripted one is what the sandbox and the
 * tests build.
 */
import { Layer } from "effect"
import { Glimpses } from "./application/Glimpses.ts"
import { PathCompletions } from "./application/PathCompletions.ts"
import { Quota } from "./application/Quota.ts"
import { ReceiptChecks } from "./application/ReceiptChecks.ts"
import { SessionCommands } from "./application/SessionCommands.ts"
import { SessionsService } from "./application/SessionsLive.ts"
import { SessionTasks } from "./application/SessionTasks.ts"
import { TaskBooks } from "./application/TaskBooks.ts"
import { ToolRegistry } from "./application/ToolRegistry.ts"

export { NoFirstTurn } from "./adapters/NoFirstTurn.ts"
export { NoSpend } from "./adapters/NoSpend.ts"
export { NoSubagents } from "./adapters/NoSubagents.ts"
export { SilentNotices } from "./adapters/SilentNotices.ts"
export { SilentWriteNotes } from "./adapters/SilentWriteNotes.ts"
export {
  asks,
  asksPermission,
  CORE_CONVERSATIONS,
  demo,
  echo,
  editAndTest,
  HANG_CUE,
  longTurn,
} from "./adapters/scripted/conversations/index.ts"
export {
  type AnyConversation,
  DAIVE_TOOL_PREFIX,
  type DynamicConversation,
} from "./adapters/scripted/engine.ts"
export { PLAYED_FILE_NAME, PlayedFile } from "./adapters/scripted/played.ts"
export {
  SCRIPTED_MODEL,
  ScriptedClaudeCode,
  ScriptedHub,
  type ScriptedOptions,
} from "./adapters/scripted/ScriptedClaudeCode.ts"
export type { CoreTool } from "./application/CoreTool.ts"
export { DRAFT_EVERY_MS } from "./application/Drafts.ts"
export { GLIMPSE_EVERY_MS, GLIMPSES_IDLE_MS, Glimpses } from "./application/Glimpses.ts"
export {
  HeldSessions,
  type SendOptions,
  type SleepCall,
  type SleepOutcome,
} from "./application/HeldSessions.ts"
export {
  OFFER_APPROVALS_FILE_NAME,
  OfferApprovals,
  type OfferView,
} from "./application/OfferApprovals.ts"
export { PathCompletions } from "./application/PathCompletions.ts"
export { PausedTurns } from "./application/PausedTurns.ts"
export { refusedForSession } from "./application/Permissions.ts"
export { QUOTA_POLL, QUOTA_READINGS_KEPT, Quota } from "./application/Quota.ts"
export { SessionCommands } from "./application/SessionCommands.ts"
export {
  type Letter,
  type OfferedBecause,
  type OfferedInLetter,
  SessionInbox,
  senderOf,
} from "./application/SessionInbox.ts"
export { SessionRequests } from "./application/SessionRequests.ts"
export { createInWorkspace, PauseTiming, PROCESSES_AT_MOST } from "./application/SessionsLive.ts"
export { type SentTasks, SessionTasks } from "./application/SessionTasks.ts"
export {
  type ClaudePluginFolder,
  type Redirect,
  type RegisteredTool,
  redirectsOf,
  ToolRegistry,
} from "./application/ToolRegistry.ts"
export { SESSION_MODEL_TEXTS, SLEEP_TEXTS, SUBAGENT_TEXTS } from "./domain/ModelTexts.ts"
export { isMine } from "./domain/mine.ts"
export { PARK_AFTER_MS, RESUME_MESSAGE } from "./domain/parking.ts"
export { SPEND_WITHIN_MS, type Spend } from "./domain/quotaSpend.ts"
export { listeningMessages } from "./domain/sendWhen.ts"
export {
  type EditsRead,
  type FoundEdit,
  readEdits,
  startEdits,
  whyTextOf,
} from "./domain/sessionEdits.ts"
export {
  type SessionCoreEvent,
  sessionEventOf,
  sessionStatusEventsOf,
} from "./domain/sessionEvents.ts"
export { legacySessionGrant, sessionsFileV1toV2 } from "./domain/sessionMigrations.ts"
export {
  SavedSession,
  SESSIONS_FILE_NAME,
  SESSIONS_FILE_SPEC,
  SessionsFile,
} from "./domain/sessionsFile.ts"
export { textsOf, turnTextOf } from "./domain/sessionTexts.ts"
export {
  afterCursor,
  alarmSinceOf,
  OVERSLEPT_MS,
  type SleepRefusal,
} from "./domain/sleep.ts"
export {
  placementWants,
  type SubagentChoice,
  subagentChoicesOf,
} from "./domain/subagents.ts"
export {
  type AgentCall,
  type AgentGate,
  type AllowWith,
  type Ask,
  type AskOutcome,
  type BoundTool,
  ClaudeCode,
  ClaudeCodeError,
  type ContextMeasured,
  type ContextWindows,
  type Conversation,
  type ConversationDraft,
  type ConversationEvent,
  type ConversationOptions,
  type ConversationRequest,
  type ConversationStarted,
  type KnownAgent,
  type ModelWindow,
  PARKED,
  type Parked,
  type SlashCommandsChanged,
  type StructuredOutput,
  type TurnRefused,
} from "./ports/ClaudeCode.ts"
export { FirstTurn } from "./ports/FirstTurn.ts"
export { JournalCursor, type JournalReads } from "./ports/JournalCursor.ts"
export { QuotaSpend } from "./ports/QuotaSpend.ts"
export {
  type SessionNoticeKind,
  type SessionNoticeLevel,
  SessionNotices,
} from "./ports/SessionNotices.ts"
export { type Reach, SessionReach } from "./ports/SessionReach.ts"
export { type OfferedSubagent, SessionSubagents } from "./ports/SessionSubagents.ts"
export { AFTER_WRITE_WAIT_MS, WriteNotes } from "./ports/WriteNotes.ts"
export { SessionHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context: `HeldSessions` (the sessions, whole: the core's own),
 * `SessionRequests` (a request answered by doing something, a launch card's), the
 * `ToolRegistry`, the `Quota`, the `PathCompletions` of `@`, the `SessionCommands` I run myself,
 * the `ReceiptChecks` (what a folder calls its checks), the `SessionTasks` of each session and the
 * `Glimpses` of the last things each one did.
 * `OfferApprovals` (my yeses to an offer starting alone) is composed by the app, beside the port
 * `SessionSubagents` it reads.
 * Needs the `ClaudeCode`, `SessionNotices` and `WriteNotes` ports, `Home`, `Redactor`, `Preferences`, `ChildEnv`,
 * the workspaces' `Worktrees` and `GitRunner`, and the platform's file system and
 * `ChildProcessSpawner`.
 */
export const SessionsLive = Layer.mergeAll(
  Glimpses.layer,
  PathCompletions.layer,
  SessionCommands.layer,
  SessionTasks.layer,
).pipe(
  Layer.provideMerge(
    SessionsService.pipe(
      Layer.provideMerge(ToolRegistry.layer),
      // The books of the sessions' tasks: the context's own, never handed on from here.
      Layer.provideMerge(TaskBooks.layer),
      // What a folder calls its checks (`package.json`, my own list): the context's own.
      Layer.provideMerge(ReceiptChecks.layer),
      // One cached read of the plan's limits, for my quotas and for a turn that was refused.
      Layer.provideMerge(Quota.layer),
    ),
  ),
)
