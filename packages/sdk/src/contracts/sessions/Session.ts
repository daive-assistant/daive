import { Effect, Schema } from "effect"
import { DrawnOutput } from "../actions/DrawnOutput.ts"
import { OperationPreview } from "../actions/OperationPreview.ts"
import { OutputForm } from "../actions/OutputForm.ts"
import { isRequired, OutputSpec } from "../actions/Specs.ts"
import { EventCursor } from "../events/Event.ts"
import { StoredGrant } from "../launch/Grant.ts"
import { LaunchDraft } from "../launch/LaunchDraft.ts"
import { ReloadBusy } from "../plugins/Plugin.ts"
import { ReceiptSummary } from "../receipts/Receipt.ts"
import { RunResult } from "../runs/RunResult.ts"
import {
  ANY_KIND,
  type FieldAbout,
  type FieldType,
  isListType,
  isRecordType,
  isTextType,
  type ScalarType,
} from "../values/FieldType.ts"
import { aboutWords } from "../values/modelSchema.ts"
import { Text } from "../values/Text.ts"
import type { Value } from "../values/Value.ts"
import { WorkspaceId } from "../workspaces/Workspace.ts"
import { SessionListen } from "./Listen.ts"
import { PermissionMode } from "./PermissionMode.ts"
import { QuotaKind } from "./Quota.ts"
import { SessionTaskCause, SessionTaskKind } from "./SessionTask.ts"
import { isSleeping, SendWhen, SessionSleep, SleepCancelledWhy } from "./Sleep.ts"
import { SUBAGENT_LIMITS, SubagentDraft } from "./Subagent.ts"

export const DEFAULT_PERMISSION_MODE: PermissionMode = "default"

/** The models a session offers by alias, besides Claude Code's own (`null`). */
export const MODEL_ALIASES = ["opus", "sonnet", "haiku"] as const

/** Claude Code's reasoning effort. */
export const Effort = Schema.Literals(["low", "medium", "high", "xhigh", "max"])
export type Effort = typeof Effort.Type

/**
 * Who opened a session and what for, as the plugin that opened it says: the core keeps it with
 * the session and reads none of it but `plugin`.
 */
export class SessionOrigin extends Schema.Class<SessionOrigin>("SessionOrigin")({
  /** The id of the plugin that opened it. */
  plugin: Schema.String,
  /** What it is among that plugin's sessions, e.g. `agent-run`. */
  kind: Schema.String,
  /** A short reference shown next to the session, e.g. `fix-ci · team/api!42`. */
  label: Schema.optionalKey(Schema.String),
  /** Where the interface leads from that label, a route of the app. */
  href: Schema.optionalKey(Schema.String),
  /** Anything else the plugin wants back with the session. */
  data: Schema.optionalKey(Schema.Unknown),
  /**
   * Its plugin shows it in a panel of its own (an editor's assistant): a surface that gathers new
   * sessions by itself leaves it out.
   */
  panel: Schema.optionalKey(Schema.Boolean),
}) {}

/** A session whose answers end with a declared result (the SDK's `outputFormat: json_schema`). */
export const SessionResultSpec = Schema.Struct({
  /** Asks for `verdict`, `summary` and `url` (the default verdict). */
  verdict: Schema.Boolean,
  /** Custom fields, under Advanced (an agent's outputs). */
  outputs: Schema.Array(OutputSpec),
  /** How those fields are shown, in the conversation as on the run's page. */
  form: Schema.optionalKey(OutputForm),
})
export type SessionResultSpec = typeof SessionResultSpec.Type

/** The worktree a session works in; `owned` (Daive made it) decides the close dialog. */
export const WorktreeLink = Schema.Struct({
  path: Schema.String,
  branch: Schema.String,
  owned: Schema.Boolean,
})
export type WorktreeLink = typeof WorktreeLink.Type

/** The result a session declared last. */
export const DeclaredResult = Schema.Struct({
  verdict: Schema.NullOr(RunResult),
  data: Schema.JsonObject,
  at: Schema.Number,
})
export type DeclaredResult = typeof DeclaredResult.Type

/**
 * What a session is opened with. The core knows no feature: a plugin that wants a session of its
 * own describes it here.
 */
export class SessionSpec extends Schema.Class<SessionSpec>("SessionSpec")({
  /** The folder Claude Code works in. */
  cwd: Schema.String,
  title: Schema.optionalKey(Schema.String),
  /** e.g. `opus`; Claude Code's default without one. */
  model: Schema.optionalKey(Schema.String),
  effort: Schema.optionalKey(Effort),
  /** Turns of one answer before Claude Code stops (a run's `limit`). */
  maxTurns: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 }))),
  permissionMode: Schema.optionalKey(PermissionMode),
  /** Added to the end of Claude Code's system prompt. */
  instructions: Schema.optionalKey(Schema.String),
  /**
   * The tools of plugins it gets, by their full name (`<plugin>_<tool>`), on top of those every
   * session gets.
   */
  tools: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * Claude Code's own tools it may use, as Claude Code names them (`Read`, `Grep`): none when
   * empty, all of them when absent. An allow list: a tool Claude Code adds later stays closed to a
   * session that names its tools. `disallowedTools` still applies on top.
   */
  builtinTools: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * Claude Code's own tools it must not use, as Claude Code names them (`Bash`, `Write`, `Edit`):
   * e.g. a session that only proposes, through a plugin's tools.
   */
  disallowedTools: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * The only tools of Daive it gets, by their full name (`<plugin>_<tool>`), instead of `tools` and
   * those every session gets: a session opened on a kind with a session policy.
   */
  daiveTools: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * Only what Daive gives it: its tools and its plugins' Claude Code folders, none of my Claude Code
   * settings (user, project, local: hooks, CLAUDE.md, MCP servers), plugins or connectors.
   */
  isolated: Schema.optionalKey(Schema.Boolean),
  origin: Schema.optionalKey(SessionOrigin),
  /** Its answers end with a declared result. */
  result: Schema.optionalKey(SessionResultSpec),
  /** The run that opened it: set only by `RunScope.openSession`. */
  run: Schema.optionalKey(Schema.String),
  /**
   * The action of that run, `<kind>:<name>` (`agent:fix-ci`): set only by `RunScope.openSession`.
   * A scripted Claude Code plays the conversation made for it (`plays.action`); the real one ignores it.
   */
  action: Schema.optionalKey(Schema.String),
  /** Set by the core from the cwd, or by the placement. */
  workspace: Schema.optionalKey(WorkspaceId),
  /** Set by the placement. */
  worktree: Schema.optionalKey(WorktreeLink),
  /**
   * Starts marked `readOutside`: set by `RunScope.openSession` while its run is marked,
   * so that every write toward the outside asks first from the first call.
   */
  readOutside: Schema.optionalKey(Schema.Boolean),
  /**
   * What it may do, chosen by whoever opens it and never by a plugin: `ME_GRANT` for a session I
   * open, its run's for one a run opens, a narrower one for a plugin's outside of any run. Nobody
   * behind it (`behind: "nobody"`): every write toward the outside is refused, before any preview.
   */
  grant: StoredGrant,
  /**
   * Sends no notification of its own: set by `RunScope.openSession` for a session of a child run,
   * whose parent's line in what waits for me covers it.
   */
  silent: Schema.optionalKey(Schema.Boolean),
  /**
   * Says nothing when a turn ends well (a session sent the same message again and again, at an
   * interval): what waits for the person and a turn that fails still notify.
   */
  quiet: Schema.optionalKey(Schema.Boolean),
  /**
   * It gets the core's tool `sleep_until` (`canSleepOf`). Absent: a session no run opened does, one
   * a run opened does not, unless its kind asks for it.
   */
  canSleep: Schema.optionalKey(Schema.Boolean),
  /**
   * It is offered my actions as subagents (`ActionKind.subagent`): a session I open, one of the
   * core's session action, one of a kind that asks for it (an agent's). Absent: none. Never for a
   * session nobody is behind, nor for a dry run's.
   */
  subagents: Schema.optionalKey(Schema.Boolean),
  /**
   * What it listens to while it is active: the subscriptions of the action its run launched, copied
   * when it opens (an agent's file read then). An event about one of its run's targets becomes a
   * letter for Claude (`EventLetter.ts`). Absent: none. Never a plugin's to set.
   */
  listens: Schema.optionalKey(Schema.Array(SessionListen)),
}) {}

/** Whether a session opened with `spec` gets the core's tool `sleep_until`. */
export const canSleepOf = (spec: Pick<SessionSpec, "canSleep" | "run">): boolean =>
  spec.canSleep ?? spec.run === undefined

/**
 * - `idle`: nothing under way; the next message starts a turn.
 * - `running`: Claude works on a turn.
 * - `waiting`: a turn waits for an answer to a request (`Session.pending`).
 * - `failed`: its last turn ended on an error.
 * - `interrupted`: a restart of Daive cut the turn it was in.
 */
export const SessionStatus = Schema.Literals([
  "idle",
  "running",
  "waiting",
  "failed",
  "interrupted",
])
export type SessionStatus = typeof SessionStatus.Type

/**
 * A turn Claude Code refused for want of quota, which waits for the limit to reset instead of
 * failing: the session stays `running`, and this says why it does not move.
 */
export const TurnPause = Schema.Struct({
  window: QuotaKind,
  /** The model whose week is full (`Opus`, `Sonnet`); `null` otherwise. */
  model: Schema.NullOr(Schema.String),
  /** Since when the turn waits (epoch ms), kept across its refusals. */
  since: Schema.Number,
  /** When the limit resets (epoch ms). The turn resumes a minute later. */
  until: Schema.Number,
  /** Refusals in a row past the announced reset. A fourth one fails the turn. */
  refusals: Schema.Int,
})
export type TurnPause = typeof TurnPause.Type

/** Whether a turn of a session in `status` is under way. */
export const isUnderWay = (status: SessionStatus) => status === "running" || status === "waiting"

/** A call Claude Code leaves to a person: allowed, denied or, for its questions, answered. */
export class PermissionRequest extends Schema.Class<PermissionRequest>("PermissionRequest")({
  /** The id of the tool call it is about. */
  id: Schema.String,
  tool: Schema.String,
  input: Schema.Unknown,
  /** Claude Code's sentence for it, when it gave one. */
  title: Schema.NullOr(Schema.String),
  /** Why Claude Code asks, when it says. */
  reason: Schema.NullOr(Schema.String),
  /** A tool with `confirm` (or one that writes in a session marked `readOutside`): exactly what a yes does. */
  preview: Schema.NullOr(OperationPreview),
  /** The words of the yes and of the no the tool gives (`confirm.allow`, `confirm.deny`). */
  yes: Schema.optionalKey(Text),
  no: Schema.optionalKey(Text),
  /**
   * What "Always allow" allows, in Claude Code's words (`Bash(npm test:*)`), for the rest of
   * the answer; absent or empty: it cannot be always allowed.
   */
  grants: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * When Claude Code first asked it (epoch milliseconds), kept when it is asked again; absent in
   * what an older Daive kept.
   */
  askedAt: Schema.optionalKey(Schema.Number),
  /** When an unanswered request parks (epoch milliseconds): the turn stops, the request stays. */
  parksAt: Schema.optionalKey(Schema.Number),
  /** Since when it is parked (epoch milliseconds): answering it resumes the session. */
  parkedAt: Schema.optionalKey(Schema.Number),
  /**
   * The secret it asks the person to type (a tool with `secret`): `owner` (a plugin's id) and
   * `name` (a secret field of its settings). The card writes the value to the vault itself, then
   * answers `Allow` (or `Deny`, "Later"): the value never reaches the answer, the tool or
   * the model.
   */
  secret: Schema.optionalKey(Schema.Struct({ owner: Schema.String, name: Schema.String })),
  /**
   * The subagent that asks (its task's id, `SessionTask.id`); absent: the session itself. It gains
   * no right: its request takes the same card.
   */
  task: Schema.optionalKey(Schema.String),
  /**
   * A launch Claude asks for (`core_launch`): its draft, which the card shows and my answer
   * launches (`AnswerLaunch`), never `AnswerPermission`.
   */
  launch: Schema.optionalKey(LaunchDraft),
  /** My yes to its launch is under way (`AnswerLaunch`): every tab shows it launching. */
  launching: Schema.optionalKey(Schema.Boolean),
  /**
   * One of my actions Claude calls as a subagent of this session (`Agent` with a key of Daive):
   * what the card shows. My yes may give it the task as I changed it (`Allow.prompt`).
   */
  subagent: Schema.optionalKey(SubagentDraft),
}) {}

export class Allow extends Schema.TaggedClass<Allow>()("Allow", {
  /** Allows what `PermissionRequest.grants` names, for the rest of the answer. */
  always: Schema.optionalKey(Schema.Boolean),
  /** The task of a subagent as its card shows it, changed by me; absent: Claude's own. */
  prompt: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(SUBAGENT_LIMITS.task))),
}) {}
export class Deny extends Schema.TaggedClass<Deny>()("Deny", {
  /** What Claude reads as the reason. */
  reason: Schema.String,
}) {}
/** The answers to the questions of an `AskUserQuestion` call, each by its question. */
export class Answer extends Schema.TaggedClass<Answer>()("Answer", {
  answers: Schema.Record(Schema.String, Schema.String),
}) {}

export const PermissionDecision = Schema.Union([Allow, Deny, Answer])
export type PermissionDecision = typeof PermissionDecision.Type

/**
 * What a request waits for, the same word on every surface (the palette, the open sessions): my approval of a tool (`permission`, with its name), my answer to a question
 * (`question`), my review of a plan (`plan`).
 */
export type RequestWait =
  | { readonly _tag: "permission"; readonly tool: string }
  | { readonly _tag: "question" }
  | { readonly _tag: "plan" }

export const requestWaitOf = (request: { readonly tool: string }): RequestWait =>
  request.tool === "AskUserQuestion"
    ? { _tag: "question" }
    : request.tool === "ExitPlanMode"
      ? { _tag: "plan" }
      : { _tag: "permission", tool: request.tool }

/**
 * Which card answers a request: a question, a plan, the secret a tool asks me to type
 * (`request.secret`, whose card writes the value to the vault itself, never in the answer), a
 * write whose preview says exactly what a yes does, or a permission.
 */
export type RequestKind = "permission" | "question" | "plan" | "confirm" | "secret"

export const requestKindOf = (
  request: Pick<PermissionRequest, "tool" | "preview" | "secret">,
): RequestKind =>
  request.tool === "AskUserQuestion"
    ? "question"
    : request.tool === "ExitPlanMode"
      ? "plan"
      : request.secret !== undefined
        ? "secret"
        : request.preview !== null
          ? "confirm"
          : "permission"

/**
 * What a session waits on, by its first request: my approval of a call ("Waiting for my
 * go-ahead · Bash npm test"), my answer to a question, a plan, or a call acting outside. Never a
 * tool's id but a permission's, which names what it runs.
 */
export type Awaited =
  | { readonly kind: "permission"; readonly tool: string; readonly subject: string }
  | { readonly kind: "question"; readonly subject: string }
  | { readonly kind: "plan" }
  | { readonly kind: "confirm"; readonly subject: string }

/** A message sent while a turn is under way: Claude reads it once that turn ended. */
export const QueuedMessage = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  /** Epoch milliseconds. */
  at: Schema.Number,
  /** Who sent it: a plugin's waits for a place behind mine. Absent: me. */
  by: Schema.optionalKey(Schema.Literals(["me", "plugin"])),
  /**
   * It leaves when something happens ("Send when…"), not in its turn: until then it stays after
   * the others, and neither my messages nor Stop touch it.
   */
  when: Schema.optionalKey(SendWhen),
  /**
   * I typed it (`SendToSession`): the `@agent-<key>` it names start once without a card in the
   * turn it opens. Absent: false.
   */
  mine: Schema.optionalKey(Schema.Boolean),
})
export type QueuedMessage = typeof QueuedMessage.Type

/** Whether `message` waits for something to happen rather than for its turn. */
export const isConditional = (message: QueuedMessage): boolean => message.when !== undefined

/**
 * Its next turn waits for a place: `working` processes work, as many as `atOnce`
 * (`Preferences.sessions.atOnce`) or more. Its messages wait in `Session.queued`.
 */
export const AwaitsPlace = Schema.Struct({
  /** Since when it waits, epoch milliseconds. */
  since: Schema.Number,
  working: Schema.Number,
  atOnce: Schema.Number,
})
export type AwaitsPlace = typeof AwaitsPlace.Type

/**
 * The last tool a session called: its name and what it acted on (a path, a command, a pattern),
 * cut to `LAST_TOOL_TARGET_LIMIT` characters.
 */
export const LastTool = Schema.Struct({
  tool: Schema.String,
  target: Schema.NullOr(Schema.String),
})
export type LastTool = typeof LastTool.Type

/** How much of Claude's last sentence a session keeps for the rows that list it. */
export const LAST_WORDS_LIMIT = 200
/** How much of the last tool's target a session keeps. */
export const LAST_TOOL_TARGET_LIMIT = 80

/**
 * What the last call of the model held of a session's context window, as the API counted it:
 * what it was sent (fresh input, cache written, cache read) and what it wrote back.
 */
export const ContextUsage = Schema.Struct({
  /** The model of that call, which the window is its own. */
  model: Schema.String,
  inputTokens: Schema.Number,
  cacheCreationTokens: Schema.Number,
  cacheReadTokens: Schema.Number,
  outputTokens: Schema.Number,
  /** The size of the model's window, as Claude Code tells it at the end of a turn; `null` before. */
  windowTokens: Schema.NullOr(Schema.Number),
})
export type ContextUsage = typeof ContextUsage.Type

/**
 * The tokens a context holds, as Claude Code's status line counts them: what the last call was
 * sent, its output aside.
 */
export const contextTokensOf = (usage: ContextUsage): number =>
  usage.inputTokens + usage.cacheCreationTokens + usage.cacheReadTokens

/**
 * What slows a session down that is neither Claude's work nor mine: Claude Code makes room in the
 * conversation (`Compacting`), or tries the API again (`Retrying`, `at` the time of its next try,
 * epoch ms). Gone at the turn's first output or end. Claude's usage limit is not one: `pause`.
 */
export const SessionDelay = Schema.Union([
  Schema.TaggedStruct("Compacting", { since: Schema.Number }),
  Schema.TaggedStruct("Retrying", {
    attempt: Schema.Number,
    of: Schema.Number,
    at: Schema.Number,
    status: Schema.NullOr(Schema.Number),
  }),
])
export type SessionDelay = typeof SessionDelay.Type

/** A letter Daive owes Claude in a session: who writes it, whether it may leave alone, its text. */
export const WaitingLetter = Schema.Struct({
  from: Schema.Literals(["runs", "events"]),
  alone: Schema.Boolean,
  /** The envelope and the sentence for Claude that follows it, as they will leave. */
  text: Schema.String,
})
export type WaitingLetter = typeof WaitingLetter.Type

/** A session of Claude Code this Daive holds. */
export class Session extends Schema.Class<Session>("Session")({
  /** Claude Code's own id for it, drawn by Daive before its first message. */
  id: Schema.String,
  title: Schema.String,
  cwd: Schema.String,
  status: SessionStatus,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(Effort),
  permissionMode: PermissionMode,
  origin: Schema.NullOr(SessionOrigin),
  /** The run that opened it: the session origin chip. */
  run: Schema.NullOr(Schema.String),
  workspace: Schema.NullOr(WorkspaceId),
  worktree: Schema.NullOr(WorktreeLink),
  /** The last result it declared. */
  result: Schema.NullOr(DeclaredResult),
  /** How its declared data is drawn, from its spec's `result.form` (an agent's output). */
  outputForm: Schema.optionalKey(DrawnOutput),
  /** A tool of trust `outside` returned in it; never cleared. */
  readOutside: Schema.Boolean,
  /**
   * What it may do (`SessionSpec.grant`), kept with it: a write toward the outside is refused when
   * nobody is behind it, even once the run that opened it is gone.
   */
  grant: StoredGrant,
  /** Epoch milliseconds. */
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  /** Whether a message was ever sent in it: without one, Claude Code does not know it yet. */
  started: Schema.Boolean,
  /** Whether a process of Claude Code is open for it. */
  live: Schema.Boolean,
  /**
   * How many tasks its process runs in the background (commands, subagents, monitors), its turn
   * over or not: while one runs, it works. Absent: none.
   */
  background: Schema.optionalKey(Schema.Number),
  /** The requests that wait for an answer. */
  pending: Schema.Array(PermissionRequest),
  /** Messages sent during the turn under way, or that wait for a place, in order. */
  queued: Schema.Array(QueuedMessage),
  /**
   * Its messages wait for my word: Daive restarted, or the last turn of a session I hold failed.
   * Nothing leaves until a new message, Send now or Send all. Absent: `false`.
   */
  queueKept: Schema.optionalKey(Schema.Boolean),
  /** What its turns cost so far, as Claude Code estimates it, in dollars. */
  costUsd: Schema.Number,
  /**
   * The last text Claude wrote in its last turn, whitespace collapsed, cut to `LAST_WORDS_LIMIT`;
   * `null` when it said nothing, or after a restart (never saved: Daive stores no conversation).
   * Shown in Daive's own rows only, never in a notification.
   */
  lastWords: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** The last tool Claude called in its last turn; `null` as `lastWords`. */
  lastTool: Schema.NullOr(LastTool).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * When I stopped its last turn (epoch milliseconds), until my next message; absent or `null`
   * when that turn ended by itself.
   */
  stoppedAt: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  /** Its context window, as the last call of the model filled it; `null` before one. */
  context: Schema.NullOr(ContextUsage).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * Its turn waits for Claude's usage limit to reset (`TurnPause`), its status still `running`;
   * absent or `null` otherwise. Cleared by a restart.
   */
  pause: Schema.optionalKey(Schema.NullOr(TurnPause)),
  /**
   * Its next turn waits for a place (`AwaitsPlace`), its messages in `queued`; absent or `null`
   * otherwise. Cleared by a restart: what was queued then waits for my word (`queueKept`).
   */
  awaitsPlace: Schema.optionalKey(Schema.NullOr(AwaitsPlace)),
  /**
   * What Daive saw done in the whole conversation, as of its last turn's end: files, commands and
   * the one flag (`ReceiptSummary`), never a command's text. Kept with the session, so a restart
   * still has it; `null` before a turn ended, and in a file that had none.
   */
  receipt: Schema.NullOr(ReceiptSummary).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** What slows it down now (`SessionDelay`); absent or `null`: nothing. Never kept: written `null`. */
  delay: Schema.optionalKey(Schema.NullOr(SessionDelay)),
  /**
   * Claude's sleep (`SessionSleep`), from its call of `sleep_until` to its wake-up message; absent
   * or `null` otherwise. Kept across restarts. Never its note.
   */
  sleep: Schema.optionalKey(Schema.NullOr(SessionSleep)),
  /**
   * The turns Daive opened alone in a row, since my last message: its wakes. Absent: none. At
   * `SLEEP_LIMITS.inARow`, `sleep_until` is refused.
   */
  wakesInARow: Schema.optionalKey(Schema.Int),
  /**
   * The last event of the journal whose letter left for Claude, for a session that listens
   * (`SessionSpec.listens`): what came after it is told, even after a restart. Absent: from when it
   * was opened.
   */
  listenedTo: Schema.optionalKey(EventCursor),
  /**
   * The offers that started alone since my last message, each `<listen id>@<target kind>:<id>`:
   * each starts alone once per target until I write again. Absent: none.
   */
  aloneUsed: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * What Daive owes Claude here and has not given yet (`letters.ts`), one per sender: each leaves
   * in a turn of its own when `alone`, else with my next message. Absent: none. Never kept: a
   * restart drops them, and what posted them posts them again.
   */
  letters: Schema.optionalKey(Schema.Array(WaitingLetter)),
}) {}

/** `RequestWait` as a schema: what the request a session waits on asks of me. */
export const RequestWaitSchema = Schema.Union([
  Schema.TaggedStruct("permission", { tool: Schema.String }),
  Schema.TaggedStruct("question", {}),
  Schema.TaggedStruct("plan", {}),
])

/**
 * A session as a row shows it: its state, its name, where it works, what it cost. Never a word of
 * the conversation (no request's content, no queued message, no result, no last words): what a
 * plugin reads of the sessions it does not hold (`Sessions.list` of the SDK).
 */
export const SessionSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  status: SessionStatus,
  /** What the first request that waits asks of me (`requestWaitOf`); `null` when none waits. */
  waitingFor: Schema.NullOr(RequestWaitSchema),
  /**
   * The request it waits on is a write whose card shows exactly what a yes does (`requestKindOf`
   * gives `confirm`); absent otherwise.
   */
  confirm: Schema.optionalKey(Schema.Boolean),
  workspace: Schema.NullOr(WorkspaceId),
  worktree: Schema.NullOr(WorktreeLink),
  cwd: Schema.String,
  run: Schema.NullOr(Schema.String),
  origin: Schema.NullOr(SessionOrigin),
  model: Schema.NullOr(Schema.String),
  /** How many tasks its process runs in the background; absent: none. */
  background: Schema.optionalKey(Schema.Number),
  costUsd: Schema.Number,
  context: Schema.NullOr(ContextUsage),
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  readOutside: Schema.Boolean,
  /** Its turn waits for Claude's usage limit to reset (`TurnPause`); absent or `null` otherwise. */
  pause: Schema.optionalKey(Schema.NullOr(TurnPause)),
  /** Claude's sleep, as every view shows it (never its note); absent or `null` otherwise. */
  sleep: Schema.optionalKey(Schema.NullOr(SessionSleep)),
})
export type SessionSummary = typeof SessionSummary.Type

/** What `session` shows as a row: `SessionSummary`, and nothing it said. */
export const sessionSummaryOf = (session: Session): SessionSummary => {
  const waiting = session.pending[0]
  return {
    id: session.id,
    title: session.title,
    status: session.status,
    waitingFor: waiting === undefined ? null : requestWaitOf(waiting),
    ...(waiting !== undefined && requestKindOf(waiting) === "confirm" ? { confirm: true } : {}),
    workspace: session.workspace,
    worktree: session.worktree,
    cwd: session.cwd,
    run: session.run,
    origin: session.origin,
    model: session.model,
    ...(session.background === undefined ? {} : { background: session.background }),
    costUsd: session.costUsd,
    context: session.context,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    readOutside: session.readOutside,
    ...(session.pause === undefined ? {} : { pause: session.pause }),
    ...(session.sleep === undefined ? {} : { sleep: session.sleep }),
  }
}

/**
 * The one derived state of a session: a request that waits for me wins over the rest; then a
 * session Claude put to sleep (asleep, due or overslept: no process, it waits to wake) is `asleep`.
 */
export type SessionActivity = "working" | "waiting" | "asleep" | "ready" | "failed" | "interrupted"

/** Whether a session's process still runs tasks in the background, its turn over or not. */
export const worksInBackground = (session: Pick<Session, "background">): boolean =>
  (session.background ?? 0) > 0

export const sessionActivityOf = (
  session: Pick<Session, "status" | "pending" | "background"> & {
    readonly sleep?: SessionSleep | null | undefined
  },
): SessionActivity => {
  if (session.pending.length > 0) return "waiting"
  if (isSleeping(session.sleep)) return "asleep"
  switch (session.status) {
    case "running":
      return "working"
    case "waiting":
      return "waiting"
    case "idle":
      return worksInBackground(session) ? "working" : "ready"
    case "failed":
    case "interrupted":
      return session.status
  }
}

/**
 * What a session's status tells: its status, a request waiting for me first (and `parked` once
 * every one it waits on is set aside), `paused` while its turn waits for Claude's usage limit to
 * reset, an idle session that never had a message told "new", one I
 * stopped "stopped" until my next message, one that ended "ready", unless tasks still run in its
 * background: then it works. One Claude put to sleep (`isSleeping`) is "asleep"; armed, its turn
 * still runs.
 */
export type SessionStatusLook = SessionStatus | "new" | "parked" | "stopped" | "paused" | "asleep"

/**
 * Whether the turn of a session waits for Claude's usage limit to reset (`Session.pause`): its
 * status is still `running`, but nothing works.
 */
export const isPaused = (
  session: Pick<Session, "status"> & { readonly pause?: TurnPause | null | undefined },
): boolean => session.status === "running" && session.pause !== undefined && session.pause !== null

export const sessionStatusLookOf = (
  session: Pick<Session, "status" | "pending" | "started" | "background"> & {
    readonly stoppedAt?: number | null | undefined
    readonly pause?: TurnPause | null | undefined
    readonly sleep?: SessionSleep | null | undefined
  },
): SessionStatusLook => {
  if (session.pending.length > 0) {
    return session.pending.every((request) => request.parkedAt !== undefined) ? "parked" : "waiting"
  }
  if (isSleeping(session.sleep)) return "asleep"
  if (isPaused(session)) return "paused"
  if (session.status !== "idle") return session.status
  if (worksInBackground(session)) return "running"
  if (!session.started) return "new"
  return session.stoppedAt === undefined || session.stoppedAt === null ? "idle" : "stopped"
}

/**
 * A file or a folder that `@` completes in a session's composer: its path as I typed toward it
 * (relative to the session's folder, `../` and absolute ones as given), without a final `/`.
 */
export const PathCompletion = Schema.Struct({
  path: Schema.String,
  kind: Schema.Literals(["file", "folder"]),
})
export type PathCompletion = typeof PathCompletion.Type

/** At most this many paths for one `@` query. */
export const PATH_COMPLETIONS_AT_MOST = 50

/** What a new session holds for the fields the skeleton did not have. */
export const SESSION_DEFAULTS = {
  effort: null,
  run: null,
  workspace: null,
  worktree: null,
  result: null,
  readOutside: false,
  queued: [],
  lastWords: null,
  lastTool: null,
  context: null,
  receipt: null,
} as const satisfies Partial<Session>

/** What can change on a held session (`SetSessionOptions`): the next turn uses it. */
export const SessionOptions = Schema.Struct({
  model: Schema.optionalKey(Schema.NullOr(Schema.String)),
  effort: Schema.optionalKey(Schema.NullOr(Effort)),
  permissionMode: Schema.optionalKey(PermissionMode),
})
export type SessionOptions = typeof SessionOptions.Type

/** The block Claude is writing now, whole, as it grows (at most 10 updates a second). */
export const SessionDraft = Schema.Struct({
  block: Schema.Literals(["text", "thinking"]),
  text: Schema.String,
  /** Epoch milliseconds. */
  at: Schema.Number,
})
export type SessionDraft = typeof SessionDraft.Type

/**
 * A command Claude Code says a session can run after `/` (its skills, its own commands, MCP
 * prompts), as it reported it last: `name` without the `/`; an MCP prompt's ends with ` (MCP)`.
 */
export const SessionSlashCommand = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  argumentHint: Schema.NullOr(Schema.String),
  /** One of Claude Code's own (`/compact`), not a skill. */
  builtin: Schema.Boolean,
})
export type SessionSlashCommand = typeof SessionSlashCommand.Type

export class UserMessage extends Schema.TaggedClass<UserMessage>()("UserMessage", {
  text: Schema.String,
}) {}
export class AssistantText extends Schema.TaggedClass<AssistantText>()("AssistantText", {
  text: Schema.String,
}) {}
/** What Claude thought before it answered, a whole block (shown folded). */
export class AssistantThinking extends Schema.TaggedClass<AssistantThinking>()(
  "AssistantThinking",
  { text: Schema.String },
) {}
export class ToolUse extends Schema.TaggedClass<ToolUse>()("ToolUse", {
  id: Schema.String,
  tool: Schema.String,
  input: Schema.Unknown,
}) {}
/**
 * What Daive knows of a call of one of its own tools beyond its result: how long it took and
 * what its handler logged. Kept in memory only, as the traces are: a conversation rebuilt from
 * Claude Code's transcript has none.
 */
export const ToolCallDetails = Schema.Struct({
  durationMs: Schema.Number,
  /** What the handler logged (a Tool's `console.log`), scrubbed; `null` when it logged nothing. */
  log: Schema.NullOr(Schema.String),
})
export type ToolCallDetails = typeof ToolCallDetails.Type

/**
 * What Daive did with a file a session wrote that belongs to the server side of a plugin it
 * reloads: the swap that began after the write, as it ended (`reloaded`, `kept`, `held`, `failed`),
 * or still under way when Daive stopped waiting (`reloading`). `plugin` is its id, `name` the name
 * its manifest gives it; `error` is one line of the plugin's own code, shown as text. A fact of the
 * live conversation, as `ToolCallDetails`: one read again after a restart has none.
 */
export const ReloadNote = Schema.Struct({
  plugin: Schema.String,
  name: Schema.String,
  outcome: Schema.Literals(["reloaded", "kept", "held", "failed", "reloading"]),
  ms: Schema.NullOr(Schema.Number),
  error: Schema.NullOr(Schema.String),
  busy: Schema.Array(ReloadBusy),
  storeChanged: Schema.Boolean,
})
export type ReloadNote = typeof ReloadNote.Type

export class ToolResult extends Schema.TaggedClass<ToolResult>()("ToolResult", {
  /** The id of the `ToolUse` it answers. */
  id: Schema.String,
  isError: Schema.Boolean,
  /** Its text, cut to `TOOL_RESULT_LIMIT` characters. */
  text: Schema.String,
  /** A call of a tool of Daive: its duration and its log. */
  details: Schema.optionalKey(ToolCallDetails),
  /** A write of a file of a plugin Daive reloads: what came of it, as Claude read it. */
  reload: Schema.optionalKey(ReloadNote),
}) {}
export class PermissionAsked extends Schema.TaggedClass<PermissionAsked>()("PermissionAsked", {
  request: PermissionRequest,
}) {}
export class PermissionAnswered extends Schema.TaggedClass<PermissionAnswered>()(
  "PermissionAnswered",
  {
    requestId: Schema.String,
    allowed: Schema.Boolean,
    /** What the person decided; absent when nobody did (the turn or the process ended first). */
    decision: Schema.optionalKey(PermissionDecision),
  },
) {}
/** The end of a turn, an interrupted one too. */
/** What one model used in a session so far, as Claude Code counts it: subagents included. */
export const ModelTokens = Schema.Struct({
  input: Schema.Number,
  output: Schema.Number,
  cacheRead: Schema.Number,
  cacheWrite: Schema.Number,
  webSearches: Schema.Number,
  costUsd: Schema.Number,
})
export type ModelTokens = typeof ModelTokens.Type

/**
 * The running totals of a process of Claude Code, per model, as its `modelUsage` gives them: they
 * grow with each answer, start over after a `/clear`, and a resumed process may carry on from the
 * totals its transcript saved or start from nothing.
 */
export const TurnUsage = Schema.Struct({ models: Schema.Record(Schema.String, ModelTokens) })
export type TurnUsage = typeof TurnUsage.Type

export class TurnFinished extends Schema.TaggedClass<TurnFinished>()("TurnFinished", {
  /** Why it failed, `null` when it did not. */
  error: Schema.NullOr(Schema.String),
  /** The session's running total after this answer, in US dollars: an estimate, not a bill. */
  costUsd: Schema.NullOr(Schema.Number),
  /**
   * The process's own total as Claude Code reported it, `null` when it gave none or zero (a
   * crash). Absent from an answer the core did not hear from Claude Code (closed, stopped).
   */
  reportedUsd: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  /** The process's running totals per model, as Claude Code reported them. */
  usage: Schema.optionalKey(TurnUsage),
  durationMs: Schema.NullOr(Schema.Number),
  /** `turns`: it failed because it reached the session's `maxTurns`, as Claude Code says it. */
  limit: Schema.optionalKey(Schema.Literal("turns")),
  /** The person stopped it: it did not end by itself. */
  stopped: Schema.optionalKey(Schema.Boolean),
  /** It ended because the session falls asleep (`sleep_until`): its process closes now. */
  asleep: Schema.optionalKey(Schema.Literal(true)),
}) {}
/** Something Daive itself says in a conversation, e.g. that its process was closed. */
export class SessionNotice extends Schema.TaggedClass<SessionNotice>()("SessionNotice", {
  level: Schema.Literals(["info", "error"]),
  text: Text,
}) {}
/** The result Claude declared at the end of an answer (`SessionSpec.result`). */
export class ResultDeclared extends Schema.TaggedClass<ResultDeclared>()("ResultDeclared", {
  /** `null` when the spec did not ask for a verdict. Capped as in `RunResult`. */
  verdict: Schema.NullOr(RunResult),
  /** The custom fields, decoded against `outputs`; at most 4 000 characters of JSON. */
  data: Schema.JsonObject,
}) {}

/**
 * A task of the session's background reported its end: why Claude goes on by itself. Its fields
 * are a fallback: while the session's tasks still know the task, the line is drawn from them.
 * Its texts come from Claude or a command: literal, cut and scrubbed.
 */
export class TaskEnded extends Schema.TaggedClass<TaskEnded>()("TaskEnded", {
  task: Schema.String,
  run: Schema.NullOr(Schema.String),
  toolUse: Schema.NullOr(Schema.String),
  kind: SessionTaskKind,
  label: Schema.String,
  state: Schema.Literals(["done", "failed", "stopped"]),
  cause: Schema.NullOr(SessionTaskCause),
  summary: Schema.NullOr(Schema.String),
  durationMs: Schema.NullOr(Schema.Number),
}) {}

/**
 * Claude's wait ended without its wake-up message (`Session.sleep` is `null` again): I wrote, I
 * cancelled it or stopped the session, its turn failed, or tasks still ran in the background when
 * the turn ended. Told live only: a conversation read again after a restart has none.
 */
export class SleepCancelled extends Schema.TaggedClass<SleepCancelled>()("SleepCancelled", {
  id: Schema.String,
  why: SleepCancelledWhy,
}) {}

export const SessionEvent = Schema.Union([
  UserMessage,
  AssistantText,
  AssistantThinking,
  ToolUse,
  ToolResult,
  PermissionAsked,
  PermissionAnswered,
  TurnFinished,
  SessionNotice,
  ResultDeclared,
  TaskEnded,
  SleepCancelled,
])
export type SessionEvent = typeof SessionEvent.Type

/** How much of a tool's result a `ToolResult` keeps. */
export const TOOL_RESULT_LIMIT = 4000

/**
 * An event in a session's conversation, at its place: `seq` grows by one per event of a session,
 * so that a reader that subscribes again drops what it already has.
 */
export class SessionEntry extends Schema.Class<SessionEntry>("SessionEntry")({
  seq: Schema.Number,
  /** Epoch milliseconds. */
  at: Schema.Number,
  event: SessionEvent,
  /**
   * Rebuilt from Claude Code's transcript for a session older than this server: `at` is the time of
   * the rebuild, not the time it happened.
   */
  rebuilt: Schema.optionalKey(Schema.Literal(true)),
}) {}

/** A session Claude Code keeps on this machine, whoever opened it. */
export class PastSession extends Schema.Class<PastSession>("PastSession")({
  id: Schema.String,
  /**
   * What the past-sessions picker shows: the name given in Claude Code, or its summary, which may
   * be the first prompt. Shown in the picker only: never a resumed session's title.
   */
  title: Schema.String,
  /** The name the person gave it in Claude Code (`/rename`); `null` when none. */
  name: Schema.NullOr(Schema.String),
  cwd: Schema.NullOr(Schema.String),
  gitBranch: Schema.NullOr(Schema.String),
  /** Epoch milliseconds. */
  lastModified: Schema.Number,
}) {}

/** Caps of a declared result, as in `RunResult`. */
export const RESULT_LIMITS = { summary: 1_000, url: 2_000, dataJson: 4_000 } as const

const scalarSchema = (type: ScalarType): { [key: string]: Value } => {
  if (isTextType(type)) {
    return type === "url" ? { type: "string", format: "uri" } : { type: "string" }
  }
  switch (type) {
    case "number":
      return { type: "number" }
    case "integer":
      return { type: "integer" }
    case "boolean":
      return { type: "boolean" }
    case "datetime":
      return {
        type: "string",
        description: "ISO-8601 date with its time, e.g. 2026-12-11T10:42:00Z",
      }
    case "date":
      return {
        type: "string",
        description: "ISO-8601 date, e.g. 2026-12-11 or 2026-12-11T10:42:00Z",
      }
    case "file":
      return {
        type: "object",
        description: "A file: its name, its media type and its bytes in base64",
        properties: {
          name: { type: "string" },
          mediaType: { type: "string" },
          base64: { type: "string" },
        },
        required: ["name", "mediaType", "base64"],
      }
  }
  if ("choice" in type) return { type: "string", enum: [...type.choice] }
  return {
    type: "string",
    description:
      type.target === ANY_KIND
        ? "A reference or a URL of the target"
        : `A reference or a URL of a target of kind ${type.target}`,
  }
}

/** `schema`, with what the person says of its field before what its type says. */
const described = (
  schema: { [key: string]: Value },
  about: FieldAbout | undefined,
): { [key: string]: Value } => {
  const words = [aboutWords(about), schema.description].filter((one) => typeof one === "string")
  return words.length === 0 ? schema : { ...schema, description: words.join(" ") }
}

const fieldSchema = (type: FieldType): { [key: string]: Value } => {
  if (isListType(type)) {
    return { type: "array", items: described(fieldSchema(type.list), type.item) }
  }
  if (!isRecordType(type)) return scalarSchema(type)
  return {
    type: "object",
    properties: Object.fromEntries(
      Object.entries(type.record).map(([name, field]) => [
        name,
        described(fieldSchema(field), type.about?.[name]),
      ]),
    ),
    required: [...(type.required ?? [])],
  }
}

const nullable = (schema: { [key: string]: Value }): { [key: string]: Value } => ({
  anyOf: [schema, { type: "null" }],
})

/**
 * The JSON Schema given to Claude Code for `spec`. Pure. An object with, when `spec.verdict`,
 * `verdict` (`ok`, `blocked` or `failed`), `summary` and `url` (http(s) or `null`), and, when
 * `spec.outputs` is not empty, `data`: an object of the outputs, each described by its
 * `description`, the optional ones nullable.
 */
export const resultJsonSchemaOf = (spec: SessionResultSpec): Value => {
  const properties: { [key: string]: Value } = {}
  const required: Array<string> = []
  if (spec.verdict) {
    properties.verdict = {
      type: "string",
      enum: ["ok", "blocked", "failed"],
      description: "ok: done; blocked: needs the person; failed: could not do it.",
    }
    properties.summary = {
      type: "string",
      maxLength: RESULT_LIMITS.summary,
      description: "What was done, in one or two sentences.",
    }
    properties.url = {
      ...nullable({ type: "string", format: "uri", maxLength: RESULT_LIMITS.url }),
      description: "The http(s) link of what was produced, or null.",
    }
    required.push("verdict", "summary", "url")
  }
  if (spec.outputs.length > 0) {
    const data: { [key: string]: Value } = {}
    const dataRequired: Array<string> = []
    for (const output of spec.outputs) {
      const schema = { ...fieldSchema(output.type), description: output.description }
      if (isRequired(output)) {
        data[output.name] = schema
        dataRequired.push(output.name)
      } else {
        data[output.name] = {
          ...nullable(fieldSchema(output.type)),
          description: output.description,
        }
      }
    }
    properties.data = {
      type: "object",
      properties: data,
      required: dataRequired,
      additionalProperties: false,
      // Not required at the top level: an answer that is blocked or failed has none to give.
      ...(spec.verdict
        ? { description: "Required when verdict is ok; leave it out when blocked or failed." }
        : {}),
    }
    if (!spec.verdict) required.push("data")
  }
  return { type: "object", properties, required, additionalProperties: false }
}
