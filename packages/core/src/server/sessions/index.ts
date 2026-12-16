/**
 * The sessions context: the sessions of Claude Code this Daive holds, the tools given to them, and
 * the port to Claude Code. The real adapter (`adapters/ClaudeCodeSdk.ts`) is never handed on from
 * here: one file composes it, for the real entry alone. The scripted one is what the sandbox and the
 * tests build.
 */

export { SilentNotices } from "./adapters/SilentNotices.ts"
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
export { PLAYED_FILE_NAME } from "./adapters/scripted/played.ts"
export {
  SCRIPTED_MODEL,
  ScriptedClaudeCode,
  ScriptedHub,
  type ScriptedOptions,
} from "./adapters/scripted/ScriptedClaudeCode.ts"
export { claudeFolderOf } from "./domain/claudeFolder.ts"
export { PARK_AFTER_MS, RESUME_MESSAGE } from "./domain/parking.ts"
export {
  SavedSession,
  SESSIONS_FILE_NAME,
  SESSIONS_FILE_SPEC,
  SessionsFile,
  sessionsV1ToV2,
} from "./domain/sessionsFile.ts"
export {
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
  type ModelWindow,
  PARKED,
  type Parked,
  type SlashCommandsChanged,
  type StructuredOutput,
} from "./ports/ClaudeCode.ts"
export {
  type SessionNoticeKind,
  type SessionNoticeLevel,
  SessionNotices,
} from "./ports/SessionNotices.ts"
