import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Subject } from "../actions/Action.ts"
import { MoveTo } from "../queue/rank.ts"
import { KnownChecks } from "../receipts/checks.ts"
import { Refused } from "../values/Refused.ts"
import { WorkspaceId } from "../workspaces/Workspace.ts"
import { COMMAND_LIMIT, RunningCommand } from "./Command.ts"
import { SessionGlimpse } from "./Glimpse.ts"
import { OfferSight, OfferStanding, SessionListen } from "./Listen.ts"
import { QuotaView } from "./Quota.ts"
import {
  PastSession,
  PathCompletion,
  PermissionDecision,
  Session,
  SessionDraft,
  SessionEntry,
  SessionOptions,
  SessionSlashCommand,
} from "./Session.ts"
import { SessionTasksChange } from "./SessionTask.ts"
import { SessionTaskOutput } from "./SessionTaskOutput.ts"
import { SessionTaskThread } from "./SessionTaskThread.ts"
import { SendWhenRequest } from "./Sleep.ts"
import { SubagentInfo } from "./Subagent.ts"

/** The sessions of Claude Code this Daive holds, and their conversations. */
export class SessionRpcs extends RpcGroup.make(
  /** The sessions held, at once and then on every change. */
  Rpc.make("WatchSessions", {
    success: Schema.Array(Session),
    stream: true,
  }),
  /**
   * The last things each session did (`SessionGlimpse`): one element per session that changed,
   * first one per held session with lines, then each change, two a second at most per session.
   * Kept in memory only: nothing after a restart until a session does something again.
   */
  Rpc.make("WatchGlimpses", {
    success: SessionGlimpse,
    stream: true,
  }),
  /**
   * Holds a new session in the folder of the workspace `workspace`, no worktree. It starts with
   * its first message (`SendToSession`). A workspace whose folder is gone is refused
   * `core.sessions.folderMissing`.
   */
  Rpc.make("CreateSession", {
    payload: { workspace: WorkspaceId, title: Schema.optionalKey(Schema.String) },
    success: Session,
    error: Refused,
  }),
  /**
   * Sends `text` to the session `id`. While a turn is under way, Claude reads it once that turn
   * ended. When as many processes work as `Preferences.sessions.atOnce`, it waits for a place in
   * `Session.queued` (`Session.awaitsPlace`), and the answer comes once it is queued. With `when`
   * ("Send when…"), it is queued whatever the session does, and leaves once its event comes, or at
   * its deadline as `atDeadline` says (`QueuedMessage.when`); a deadline past or more than 7 days
   * ahead is refused `core.sessions.sendWhenDeadline`.
   */
  Rpc.make("SendToSession", {
    payload: {
      id: Schema.String,
      text: Schema.String,
      when: Schema.optionalKey(SendWhenRequest),
    },
    error: Refused,
  }),
  /** The conversation of the session `id`: what it holds so far, then each event as it comes. */
  Rpc.make("WatchSession", {
    payload: { id: Schema.String },
    success: SessionEntry,
    error: Refused,
    stream: true,
  }),
  /** The block Claude is writing in the session `id`, whole, as it grows; `null` between blocks. */
  Rpc.make("WatchSessionDraft", {
    payload: { id: Schema.String },
    success: Schema.NullOr(SessionDraft),
    error: Refused,
    stream: true,
  }),
  /**
   * The slash commands Claude Code reported for the session `id`, at once and on every change;
   * `null` while no process of it told (a process opens at the first turn and may close).
   */
  Rpc.make("WatchSessionSlashCommands", {
    payload: { id: Schema.String },
    success: Schema.NullOr(Schema.Array(SessionSlashCommand)),
    error: Refused,
    stream: true,
  }),
  /** Answers the request `requestId` the session `id` waits on. */
  Rpc.make("AnswerPermission", {
    payload: { id: Schema.String, requestId: Schema.String, decision: PermissionDecision },
    error: Refused,
  }),
  /**
   * Runs `command` myself: in my own shell, in the folder of the session
   * `id`, without a terminal. Once it ends, Claude gets what it printed: as the answer to the
   * request `request` when I ran it from that request's card (a Bash call it asks to make), else
   * as a message, which Claude answers. One at a time per session
   * (`core.sessions.commandRunning`).
   */
  Rpc.make("RunCommand", {
    payload: {
      id: Schema.String,
      command: Schema.String.check(Schema.isMaxLength(COMMAND_LIMIT)),
      request: Schema.optionalKey(Schema.String),
    },
    success: RunningCommand,
    error: Refused,
  }),
  /** Stops the command `run` under way in the session `id`: Claude gets what it printed so far. */
  Rpc.make("StopCommand", {
    payload: { id: Schema.String, run: Schema.String },
    error: Refused,
  }),
  /**
   * The command I run in the session `id`, with what it printed so far, at once and as it prints
   * (at most 4 times a second); `null` while none runs.
   */
  Rpc.make("WatchSessionCommand", {
    payload: { id: Schema.String },
    success: Schema.NullOr(RunningCommand),
    error: Refused,
    stream: true,
  }),
  /** Model, effort and mode of the session `id`, from its next turn on. */
  Rpc.make("SetSessionOptions", {
    payload: { id: Schema.String, options: SessionOptions },
    success: Session,
    error: Refused,
  }),
  /** Changes a message still queued in the session `id`; it keeps its place. */
  Rpc.make("EditQueuedMessage", {
    payload: { id: Schema.String, message: Schema.String, text: Schema.String },
    error: Refused,
  }),
  /** Takes a message out of the queue of the session `id`: it is never sent. */
  Rpc.make("RemoveQueuedMessage", {
    payload: { id: Schema.String, message: Schema.String },
    error: Refused,
  }),
  /**
   * Moves the message `message` queued in the session `id` to the top, the end, or beside another
   * of its messages (`MoveTo`, whose `run` names that message). One of them no longer queued is
   * refused `core.sessions.queueChanged`: nothing moves.
   */
  Rpc.make("MoveQueuedMessage", {
    payload: { id: Schema.String, message: Schema.String, to: MoveTo },
    error: Refused,
  }),
  /**
   * Sends the message `message` queued in the session `id` now: the turn under way is stopped,
   * the others stay queued, and this one starts the next turn, past the places. It lifts
   * `Session.queueKept`.
   */
  Rpc.make("SendQueuedNow", {
    payload: { id: Schema.String, message: Schema.String },
    error: Refused,
  }),
  /**
   * The messages of the session `id` that wait for a place, or for my word (`Session.queueKept`,
   * which it lifts: Send all): `start: true` sends the first one now,
   * past the places (Start now); `false` lets them go in their turn. A session with nothing queued
   * is refused `core.sessions.notQueued`.
   */
  Rpc.make("ReleaseQueue", {
    payload: { id: Schema.String, start: Schema.Boolean },
    error: Refused,
  }),
  /**
   * Sends the paused turn of the session `id` now, without waiting for the limit to reset. Refused
   * again by Claude, it stays paused. A session whose turn is not paused is refused
   * `core.sessions.notPaused`.
   */
  Rpc.make("RetryPausedTurn", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * "Wake now": the sleeping session `id` (asleep, due or overslept) wakes up at once, in its own
   * mode, on my place: neither the place kept for me nor the pause of the automations holds it. A
   * session that does not sleep is refused `core.sessions.notAsleep`.
   */
  Rpc.make("WakeSession", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * "Cancel the wake-up" and "Discard": the session `id` no longer waits; Claude is not told. A
   * session that does not sleep is refused `core.sessions.notAsleep`.
   */
  Rpc.make("CancelSleep", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /** Ends the turn under way; the session stays, for the next message. */
  Rpc.make("InterruptSession", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * The tasks of the session `id` (its subagents, commands, monitors, workflows) and what Claude
   * waits on now: a reset at once, then each change by key, at most 4 times a second for what only
   * counts. What Claude waits on is told once it waited 2 seconds.
   */
  Rpc.make("WatchSessionTasks", {
    payload: { id: Schema.String },
    success: SessionTasksChange,
    error: Refused,
    stream: true,
  }),
  /**
   * What the subagent `task` of the session `id` did, read again from what Claude Code keeps once
   * it moved, at most once a second: the whole of it at once, then from its first entry that
   * changed. Empty, and open, while Claude Code keeps nothing of it yet. Refused
   * `core.sessions.taskNoThread` for a task that is not a subagent.
   */
  Rpc.make("WatchSessionTask", {
    payload: { id: Schema.String, task: Schema.String },
    success: SessionTaskThread,
    error: Refused,
    stream: true,
  }),
  /**
   * What the command `task` (a shell or a monitor) of the session `id` printed: its last 8 kB,
   * cleaned and scrubbed, as Claude Code gives it while it runs, else as the file of its report
   * holds it. Claude Code pushes nothing: read it again to follow it. `available: false` when
   * Claude Code no longer has it. Refused `core.sessions.taskUnknown` for a task Daive does not
   * know, and `core.sessions.outputRefused` for a file Daive will not read.
   */
  Rpc.make("ReadSessionTaskOutput", {
    payload: { id: Schema.String, task: Schema.String },
    success: SessionTaskOutput,
    error: Refused,
  }),
  /**
   * Stops the task `task` of the session `id`, and first what it started; Claude may start it
   * again. One that already ended is left as it is. The turn goes on.
   */
  Rpc.make("StopSessionTask", {
    payload: { id: Schema.String, task: Schema.String },
    error: Refused,
  }),
  /**
   * Sends what the call `toolUse` of the session `id` runs in the foreground to the background, by
   * its call, which is what Claude Code knows: Claude speaks again, and it goes on. Refused
   * `core.sessions.taskNotForeground` once Claude no longer waits on it.
   */
  Rpc.make("BackgroundSessionTask", {
    payload: { id: Schema.String, toolUse: Schema.String },
    error: Refused,
  }),
  /** Stops holding the session `id`. Claude Code keeps its conversation. */
  Rpc.make("RemoveSession", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * Closes the session `id`: stops holding it and, for a worktree Daive owns, keeps or removes it
   * (removal refused, with why, when something would be lost).
   */
  Rpc.make("CloseSession", {
    payload: { id: Schema.String, worktree: Schema.Literals(["keep", "remove"]) },
    error: Refused,
  }),
  /**
   * What `@` completes in the composer of the session `id`: the files and folders that match
   * `query`, best first, at most `PATH_COMPLETIONS_AT_MOST`. A query with a `/` lists that folder
   * (relative to the session's folder, `../` and `~/` included) by the start of a name; one
   * without searches the session's project by name. Names only, never a file's content; a folder
   * that cannot be read gives none.
   */
  Rpc.make("ListSessionPaths", {
    payload: { id: Schema.String, query: Schema.String.check(Schema.isMaxLength(1024)) },
    success: Schema.Array(PathCompletion),
    error: Refused,
  }),
  /**
   * What this project calls its checks, beyond the vocabulary, for the folder of the session `id`:
   * the scripts of its `package.json` that run tests, type checks, linters or builds, and my own
   * list (Settings › Sessions). Read only; names and kinds, never a script's text. A file that
   * cannot be read gives no script.
   */
  Rpc.make("ListReceiptChecks", {
    payload: { id: Schema.String },
    success: KnownChecks,
    error: Refused,
  }),
  /**
   * My actions this session is offered as subagents, now: those whose kind works as a subagent and
   * whose binding takes what the session works on (its run's targets, else its worktree and its
   * workspace), but its own action. Empty for a session that has none. Read only.
   */
  Rpc.make("ListSessionSubagents", {
    payload: { id: Schema.String },
    success: Schema.Array(SubagentInfo),
    error: Refused,
  }),
  /**
   * Where the offers of `listens` by the action `listener` stand: whether each asks me first or
   * starts alone as I allowed, and what I would allow now (`sight`, `null` when it offers nothing
   * Daive knows). Read only.
   */
  Rpc.make("ListOfferStandings", {
    payload: { listener: Subject, listens: Schema.Array(SessionListen) },
    success: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        standing: OfferStanding,
        sight: Schema.NullOr(OfferSight),
      }),
    ),
    error: Refused,
  }),
  /**
   * My yes to the offer of `listen` by `listener` starting alone, on what I saw (`seen`,
   * `offerSeenOf` of its sight): kept on this machine, never in a file. Only `OfferAloneSwitch`
   * sends it. Refused `core.sessions.offerChanged` when what it would start is no longer what I
   * saw, `core.sessions.offerUnknown` when Daive does not know the agent it offers.
   */
  Rpc.make("AllowOfferAlone", {
    payload: { listener: Subject, listen: SessionListen, seen: Schema.String },
    error: Refused,
  }),
  /** The offer `id` of `listener` asks me first again, at once, even in a session already open. */
  Rpc.make("AskOfferFirst", {
    payload: { listener: Subject, id: Schema.String },
    error: Refused,
  }),
  /** The most recent sessions Claude Code keeps on this machine. */
  Rpc.make("ListPastSessions", {
    payload: { limit: Schema.Number },
    success: Schema.Array(PastSession),
    error: Refused,
  }),
  /** Holds the past session `id` again, with its conversation, to go on with it. */
  Rpc.make("ResumeSession", {
    payload: { id: Schema.String },
    success: Session,
    error: Refused,
  }),
  /**
   * How much of my Claude plan's limits I used, where the pace leads and who spent what Daive
   * spent, at once and then on every change: read again every minute while it is watched. No
   * window when they do not apply (an API key); a read that fails sends nothing, so what was sent
   * last stays.
   */
  Rpc.make("WatchQuota", {
    success: QuotaView,
    stream: true,
  }),
) {}
