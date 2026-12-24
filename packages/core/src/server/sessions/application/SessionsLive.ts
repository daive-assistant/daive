import { basename } from "node:path"
import {
  Allow,
  aloneHeldUntil,
  boundedResultOf,
  cancelledPrefixOf,
  canSleepOf,
  type DeclaredResult,
  Deny,
  dryRunModeOf,
  inertPluginMessages,
  isConditional,
  isSleeping,
  isTextKey,
  isUnderWay,
  type KnownChecks,
  LAUNCH_PARK_MS,
  lettersMessageOf,
  literal,
  ME_GRANT,
  type MoveTo,
  mentionedKeysOf,
  modeAtMost,
  nextTurn,
  PermissionAnswered,
  PermissionAsked,
  type PermissionDecision,
  type PermissionMode,
  PermissionRequest,
  pluginMessageOf,
  type QueuedMessage,
  type QuotaWindow,
  type ReceiptBook,
  Refused,
  type ReloadNote,
  ResultDeclared,
  RunResult,
  receiptBook,
  SESSION_DEFAULTS,
  SESSION_TASK_LIMITS,
  type SendWhenRequest,
  Session,
  type SessionDelay,
  SessionEntry,
  type SessionEvent,
  SessionNotice,
  type SessionOptions,
  SessionOrigin,
  type SessionSlashCommand,
  type SessionSleep,
  SessionSpec,
  SessionsMessages,
  SLEEP_LIMITS,
  SLEEP_TOOL_NAME,
  SleepCancelled,
  type SleepCancelledWhy,
  SPAN_ATTRIBUTES,
  SPAN_NAMES,
  TaskEnded,
  type Text,
  type ToolCallDetails,
  ToolResult,
  TurnFinished,
  type TurnPause,
  type TurnWaiting,
  UserMessage,
  type WaitingLetter,
  type Wake,
  WorkspacesMessages,
  wakeMessageOf,
  worksInBackground,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import type { SessionCall, SessionTool } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Deferred,
  type Duration,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  PubSub,
  Schedule,
  Schema,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import {
  Confinement,
  cleanOutput,
  Home,
  MODEL_TEXTS,
  PluginGate,
  Redactor,
} from "../../platform/index.ts"
import { Preferences } from "../../settings/index.ts"
import { WouldDos } from "../../shadow/index.ts"
import { Workspaces, WorktreePreparation, Worktrees } from "../../workspaces/index.ts"
import {
  closeRefusal,
  idlest,
  PROCESSES_AT_MOST,
  processWorks,
  reapable,
  restingStatus,
  statusAfterRestart,
  takesPlace,
} from "../domain/activity.ts"
import { contextAfter, withWindow } from "../domain/context.ts"
import { totalAfter } from "../domain/costs.ts"
import { foldLastOfTurn } from "../domain/lastWords.ts"
import {
  reloadLineOf,
  SESSION_MODEL_TEXTS,
  SESSION_TOOL_TEXTS,
  SUBAGENT_TEXTS,
} from "../domain/ModelTexts.ts"
import { isMine } from "../domain/mine.ts"
import {
  asked,
  decisionFor,
  keptOf,
  parkedAt,
  RESUME_MESSAGE,
  sameCall,
  scrubbedRequest,
  settling,
  shownOf,
  step,
  type Wait,
} from "../domain/parking.ts"
import {
  type AfterRefusal,
  afterRefusal,
  dueToResume,
  eventResetOf,
  PAUSE_EVERY_MS,
  PAUSE_MARGIN_MS,
  REFUSALS_AT_MOST,
  RESUME_AFTER_START_MS,
  RESUME_AT_MOST,
  samePause,
} from "../domain/pause.ts"
import * as Queue from "../domain/queue.ts"
import { releaseOf, sendWhenDeadlineOk, sendWhenOf } from "../domain/sendWhen.ts"
import {
  queuedOf,
  SESSION_QUEUES_FILE_NAME,
  SESSION_QUEUES_FILE_SPEC,
  type SessionQueuesFile,
  savedQueuesOf,
} from "../domain/sessionQueuesFile.ts"
import {
  SESSIONS_FILE_NAME,
  SESSIONS_FILE_SPEC,
  SESSIONS_FILE_VERSION,
} from "../domain/sessionsFile.ts"
import {
  armedSleepOf,
  cursorBefore,
  dueAtOf,
  heldAs,
  keptNoteOf,
  type SleepAfterTurn,
  sleepAfterTurn,
  sleepIdOf,
  sleepRefusalOf,
  wokenSleep,
} from "../domain/sleep.ts"
import { offeredDigest, shadowedOf } from "../domain/subagents.ts"
import { liveTasks, type TaskReport } from "../domain/taskBook.ts"
import { resumedTitleOf } from "../domain/titles.ts"
import {
  type AgentCall,
  type AskOutcome,
  type BoundTool,
  ClaudeCode,
  type ClaudeCodeError,
  type Conversation,
  type ConversationEvent,
  type ConversationRequest,
  type KnownAgent,
  PARKED,
  type TurnRefused,
} from "../ports/ClaudeCode.ts"
import { FirstTurn } from "../ports/FirstTurn.ts"
import { JournalCursor, type JournalReads } from "../ports/JournalCursor.ts"
import {
  type SessionNoticeKind,
  type SessionNoticeLevel,
  SessionNotices,
} from "../ports/SessionNotices.ts"
import { EDITING_TOOLS, SessionReach } from "../ports/SessionReach.ts"
import { type OfferedSubagent, SessionSubagents } from "../ports/SessionSubagents.ts"
import { WriteNotes } from "../ports/WriteNotes.ts"
import { type DraftCell, makeDraftCell } from "./Drafts.ts"
import {
  HeldSessions,
  type SendOptions,
  type SleepCall,
  type SleepOutcome,
} from "./HeldSessions.ts"
import { PausedTurns } from "./PausedTurns.ts"
import { guarded } from "./Permissions.ts"
import { Quota } from "./Quota.ts"
import { ReceiptChecks } from "./ReceiptChecks.ts"
import { type Letter, type OfferedInLetter, SessionInbox, senderOf } from "./SessionInbox.ts"
import { SessionRequests } from "./SessionRequests.ts"
import { AGENT_TOOL, makeSubagentGate, type SubagentPass } from "./SubagentGate.ts"
import { TaskBooks } from "./TaskBooks.ts"
import { type RegisteredTool, ToolRegistry } from "./ToolRegistry.ts"

export { PROCESSES_AT_MOST } from "../domain/activity.ts"

/** How many times, and how far apart, the first message of a subagent's thread is looked for. */
const THREAD_TRIES = 5
const THREAD_PAUSE = "500 millis"

/** How long a process is given to list the agents it knows. */
const AGENTS_SECONDS = 10

/** How long an interrupted turn has to end before its process is closed. */
const INTERRUPT_SECONDS = 5

/** How long the conversation of a session that is no longer held can still be read (`entries`). */
const READ_AFTER = "5 minutes"

/** How long the plan's limits are given to be read for a refusal that told no time. */
const REFUSAL_QUOTA_SECONDS = 30
/** How long a first turn waits for what begins with it (`FirstTurn`) before Claude reads it. */
const FIRST_TURN_WAIT = "5 seconds"

/**
 * The rhythm of the turns paused for want of quota: how often they are looked at, how long past
 * the reset one resumes, how many resume at one pass, and how long after a start none does (ms). A
 * reference, so that a test shortens it.
 */
export const PauseTiming = Context.Reference<{
  readonly every: Duration.Input
  readonly margin: number
  readonly atMost: number
  readonly afterStart: number
}>("@daive/core/server/sessions/PauseTiming", {
  defaultValue: () => ({
    every: `${PAUSE_EVERY_MS / 1000} seconds` as const,
    margin: PAUSE_MARGIN_MS,
    atMost: RESUME_AT_MOST,
    afterStart: RESUME_AFTER_START_MS,
  }),
})

/** A process of Claude Code open for a session. */
interface Process {
  readonly conversation: Conversation
  /** What it was opened with. */
  readonly request: ConversationRequest
  readonly scope: Scope.Closeable
  /** What the session had cost when it opened, and whether Claude Code carries on from it. */
  readonly costBefore: number
  continues: boolean | null
  /**
   * The `ToolRegistry`'s revision when it opened: once it changed (the shape of a tool, a
   * plugin's rules or a Claude Code folder), the next turn opens a new process on the same
   * conversation.
   */
  readonly revision: string
  /** My actions Claude Code knows as its subagents, each under its key. */
  readonly subagents: ReadonlyArray<OfferedSubagent>
  /** The keys Claude Code runs another definition under: the gate never judges them. */
  readonly shadowed: ReadonlySet<string>
  /**
   * What it was offered (`offeredDigest`): once what the session is offered differs, an idle one
   * is opened again at the next turn. Never the instructions, which go with each call.
   */
  readonly offeredDigest: string
}

/** A request that waits for the person (`domain/parking.ts`), and where its answer goes. */
interface Waiting {
  wait: Wait
  /** The turn that asks it, while it asks it live. */
  answer: Deferred.Deferred<AskOutcome> | null
  /** Answered after it parked: held for the turn started for it, dropped when that turn ends. */
  armed: boolean
  /** My own answer, when what Claude Code got of it differs (a subagent's card): what is shown. */
  mine?: PermissionDecision
  /** The id of the call that asks it live (`canUseTool`'s `toolUseID`), even on a card it revived. */
  toolUse?: string
}

/** A session Daive holds, and what it keeps of it in memory. */
interface Held {
  session: Session
  /** What it was opened with; `SetSessionOptions` changes model, effort and mode. */
  spec: SessionSpec
  /** Its conversation, as far as this Daive saw or read it. */
  readonly entries: Array<SessionEntry>
  readonly feed: PubSub.PubSub<SessionEntry>
  /**
   * What it did, followed entry by entry (`ReceiptBook`); its summary is `Session.receipt`, set
   * when a turn ends. A new one reads the entries again when its folder changes.
   */
  receipts: ReceiptBook
  /** What the book calls a check, beyond the vocabulary (`ReceiptChecks`), as it was read last. */
  known: KnownChecks
  /** The block Claude is writing, kept apart from the entries. */
  readonly draft: DraftCell
  /**
   * The slash commands its last process reported; `null` until one did. In memory only: a
   * process that opens again tells them again.
   */
  readonly slashCommands: SubscriptionRef.SubscriptionRef<ReadonlyArray<SessionSlashCommand> | null>
  /** Reads what Claude Code keeps of a conversation that started before this Daive did, once. */
  load: Effect.Effect<void>
  process: Process | null
  /** Whether Claude works on a turn: on a message, or one it started by itself. */
  turn: boolean
  /** Completed when the turn under way ends. */
  turnEnded: Deferred.Deferred<void> | null
  /**
   * Set while the turn under way did not reach Claude Code yet (its process opens); completed once
   * its message left, or could not.
   */
  leaving: Deferred.Deferred<void> | null
  /** The messages that wait for the turn under way to end, or for a place (`Session.queued`). */
  queue: Queue.Queue
  /**
   * The messages that wait for something to happen ("Send when…", `QueuedMessage.when`), shown
   * after the others in `Session.queued`: neither a turn, nor Stop, nor my word touches them.
   */
  later: Queue.Queue
  /**
   * Its queue waits for my word (`Session.queueKept`): Daive restarted, or the last turn of a
   * session of no run failed. Nothing leaves it until I send, Send now or Send all.
   */
  kept: boolean
  /** The requests that wait for the person, asked live or parked, by id. */
  readonly waits: Map<string, Waiting>
  /** Since when it works on nothing, epoch milliseconds. */
  idleSince: number
  /** The person asked to stop the turn under way: its end says so. */
  stopping: boolean
  /**
   * The duration and log of each call of a tool of Daive that ended, by its `tool_use` id, until
   * its result comes from Claude Code and carries them. In memory only.
   */
  readonly calls: Map<string, ToolCallDetails>
  /**
   * Each call of a tool of Daive whose handler runs, by its `tool_use` id: its result coming
   * meanwhile means Claude Code sent the call to the background. In memory only.
   */
  readonly running: Map<string, { readonly name: string; backgrounded: boolean }>
  /**
   * What Daive did with each file Claude wrote that belongs to a plugin it reloads, by its
   * `tool_use` id, until its result comes from Claude Code and carries it. In memory only.
   */
  readonly reloads: Map<string, ReloadNote>
  /** Claude Code refused the turn under way for want of quota; told right before its end. */
  refused: TurnRefused | null
  /** The pause the turn under way comes from, until Claude writes or calls something. */
  resumedFrom: TurnPause | null
  /** Its paused turn is being resumed: a second resume leaves at once. */
  resuming: boolean
  /**
   * How many tasks of its background restarts of Daive cut (`SavedSession.cut`): said after the
   * transcript read back at each opening, until my next message.
   */
  cut: number
  /**
   * The note Claude left for its wake-up (`sleep_until`), kept in `sessions.json` beside the
   * session, never in it; `null` without a sleep.
   */
  sleepNote: string | null
  /** When its turn under way began: a sleep listens to the events from there by default. */
  turnFrom: number
  /**
   * The mode its turns open in since Daive woke it alone: mine by default at most. `null`: its
   * own. My next message gives it its own again.
   */
  lowered: PermissionMode | null
  /**
   * What Daive owes Claude here and has not given yet (`SessionInbox`), one per sender, with when
   * each was posted. In memory: what posts them posts them again after a restart.
   */
  readonly letters: Map<string, { readonly letter: Letter; readonly at: number }>
  /** The passes of its subagents, by key (`SubagentGate`). In memory: a restart loses them. */
  readonly passes: Map<string, SubagentPass>
  /** What the letters of the turn under way offered, by key: the latest of each (its card's). */
  readonly offers: Map<string, OfferedInLetter>
  /** The calls of `Agent` its gate let through or asked about, by `tool_use` id: their key. */
  readonly gated: Map<string, string>
  /** Its gate judges one call at a time. */
  readonly gateLock: Semaphore.Semaphore
}

/**
 * What a process tells only within a turn: told while none is under way, Claude Code started one
 * by itself (a task of its background ended, and it answers that).
 */
const IN_TURN: ReadonlySet<ConversationEvent["_tag"]> = new Set<ConversationEvent["_tag"]>([
  "ConversationDraft",
  "ContextMeasured",
  "AssistantText",
  "AssistantThinking",
  "ToolUse",
  "ToolResult",
  "StructuredOutput",
])

/** How much of a call's log is kept: its end. */
const CALL_LOG_LIMIT = 65_536

// biome-ignore lint/suspicious/noExplicitAny: a tool of any parameters
type AnyTool = SessionTool<any>

const refused = (message: Text) => new Refused({ message })

/** `decision` as it goes on: "always" only for a request that says what it would allow. */
const normalized = (request: PermissionRequest, decision: PermissionDecision) =>
  decision._tag === "Allow" && decision.always === true && (request.grants ?? []).length === 0
    ? new Allow()
    : decision

/**
 * The sessions of Claude Code this Daive holds, the one way to Claude for the core and the
 * plugins alike. It knows no feature: a session is what its `SessionSpec` says.
 *
 * - Daive draws the id of a session before its first message, which starts it.
 * - One process stays open per session between turns, closed once idle for `IDLE_MS`; once
 *   `Preferences.sessions.atOnce` are open, the one idle the longest is closed for a new one,
 *   never a working one. The next message opens it again.
 * - A message sent during a turn waits for it to end, in `Session.queued`, where it can be written
 *   again at its place, moved, taken out or sent now; it enters the conversation when Claude gets
 *   it. What a session of no run queued is kept in `session-queues.json`: after a restart, or once
 *   its turn failed, it waits for my word (`queueKept`), and nothing leaves until I say so.
 * - A turn waits for a place while `Preferences.sessions.atOnce` processes work (`takesPlace`):
 *   my messages, a plugin's outside a run, the resume of a paused turn of no run (`nextTurn`:
 *   mine first, then the oldest; one not mine leaves a place free). Never a turn the body of a
 *   live run sends, the resume of a live run's paused turn, one Claude Code starts by itself, the
 *   "continue" of an answer, nor Start now; past
 *   `PROCESSES_AT_MOST` working processes, a new one is refused.
 * - A request nobody answers in time parks (`domain/parking.ts`): kept across restarts, answering
 *   it resumes the session with "continue", and Claude's same call gets the answer.
 * - The block Claude writes comes as drafts, at most 10 a second, apart from the conversation.
 * - Daive keeps no conversation: Claude Code's transcript is read again after a restart.
 * - After a restart, a session that was working comes back `interrupted` (or `waiting`, on what
 *   it parked), and nothing starts again by itself; but a turn paused for Claude's usage limit
 *   keeps its pause, and resumes once due, never in the first minute (`PauseTiming.afterStart`).
 */
export const SessionsService = Layer.effectContext(
  Effect.gen(function* () {
    const claude = yield* ClaudeCode
    const taskBooks = yield* TaskBooks
    const registry = yield* ToolRegistry
    const notices = yield* SessionNotices
    const writeNotes = yield* WriteNotes
    const preferences = yield* Preferences
    const receiptChecks = yield* ReceiptChecks
    const quota = yield* Quota
    const timing = yield* PauseTiming
    // Optional: a test of the sessions alone has no journal, where nothing happened.
    const journal = Option.getOrElse(
      yield* Effect.serviceOption(JournalCursor),
      (): JournalReads => ({ happened: () => Effect.succeed(null) }),
    )
    // Optional: a test of the sessions alone has no review, which nothing begins.
    const firstTurn = Option.getOrNull(yield* Effect.serviceOption(FirstTurn))
    // Optional: a test of the sessions alone has no catalog, and offers no subagent.
    const subagentsPort = Option.getOrNull(yield* Effect.serviceOption(SessionSubagents))
    // Optional: a test of the sessions alone has neither a space nor Dave, and no session reaches
    // beyond its folder.
    const reachPort = Option.getOrNull(yield* Effect.serviceOption(SessionReach))
    const redactor = yield* Redactor
    const wouldDos = yield* WouldDos
    const gate = yield* PluginGate
    const worktrees = yield* Worktrees
    const workspaces = yield* Workspaces
    const preparation = yield* WorktreePreparation
    const fs = yield* FileSystem.FileSystem
    const confinement = yield* Confinement
    const home = yield* Home
    const scope = yield* Effect.scope
    const file = yield* home.file(SESSIONS_FILE_NAME, SESSIONS_FILE_SPEC)
    const queuesFile = yield* home.file(SESSION_QUEUES_FILE_NAME, SESSION_QUEUES_FILE_SPEC)
    /** What `session-queues.json` holds, as last written: written again only once it changed. */
    let savedQueues = JSON.stringify(yield* queuesFile.read)

    /** A sentence from outside (Claude Code, a decoder), scrubbed of every known secret. */
    const outside = (message: string) => Effect.map(redactor.scrub(message), literal)
    /** A refusal whose sentence came from outside, scrubbed. */
    const refusedAs = (message: string) => Effect.map(outside(message), refused)
    /**
     * The mode of a session opened without one (Settings › Sessions): every way of opening one
     * comes here, a plugin's, a run's, a past session resumed, so that none falls back to `default`
     * on its own. A mode the opener gives is kept.
     */
    const defaultMode = Effect.map(preferences.get, (now) => now.sessions.permissionMode)

    const held = new Map<string, Held>()
    /** Those no longer held, for `READ_AFTER`: a plugin hears that one went once it is gone. */
    const gone = new Map<string, Held>()
    const list = yield* SubscriptionRef.make<ReadonlyArray<Session>>([])
    const events = yield* PubSub.unbounded<{
      readonly sessionId: string
      readonly entry: SessionEntry
    }>()
    /** Each letter as it left (`SessionInbox.sent`). */
    const sentLetters = yield* PubSub.unbounded<{
      readonly session: string
      readonly key: string
    }>()
    /** Daive stops: what waits is kept as it stands, parked, for the next one. */
    let stopping = false
    /** When this Daive started: nothing paused resumes in its first minute. */
    const startedAt = yield* Clock.currentTimeMillis
    /** Lets one turn through at a time: who takes a place is decided by one, then the next. */
    const turns = yield* Semaphore.make(1)
    /** The sentences of a failure of Daive's own, as the end of a turn tells them (English). */
    const sentences = new CatalogRegistry({ warn: () => undefined })
    sentences.register(SessionsMessages)
    sentences.register(WorkspacesMessages)

    /** The sessions as they now are, the latest first. */
    const latestFirst = () =>
      [...held.values()].toSorted((a, b) => b.session.createdAt - a.session.createdAt)

    /**
     * What the file keeps of each session as it is shown, by the one shown: a session changes by a
     * new one, so a write makes again only the rows that changed since the last.
     */
    const filed = new WeakMap<Session, Session>()

    /** References and states only: no queued text, no words of Claude, no letter. */
    const filedOf = (shown: Session) => {
      const known = filed.get(shown)
      if (known !== undefined) return known
      const { letters: _letters, ...session } = shown
      const made = new Session({
        ...session,
        queued: [],
        awaitsPlace: null,
        pending: [],
        lastWords: null,
        lastTool: null,
        delay: null,
      })
      filed.set(shown, made)
      return made
    }

    /** Writes the files of the sessions as they now are. */
    const writeFiles = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const scrub = yield* redactor.scrubber
      const all = latestFirst()
      yield* file.write({
        version: SESSIONS_FILE_VERSION,
        sessions: all.map(({ session, spec, waits, cut, sleepNote }) => ({
          // No tool input but what is parked, scrubbed; a restart drops the rest anyway.
          session: filedOf(session),
          spec,
          parked: keptOf(
            [...waits.values()].map(({ wait }) => wait),
            now,
          ).map((request) => scrubbedRequest(request, scrub)),
          ...(cut > 0 ? { cut } : {}),
          ...(sleepNote === null || (session.sleep ?? null) === null ? {} : { sleepNote }),
        })),
      })
      const queues = savedQueuesOf(
        all.map(({ session, queue, later, kept }) => ({
          session: session.id,
          run: session.run,
          kept,
          messages: [...queue, ...later],
        })),
        scrub,
      )
      const written = JSON.stringify(queues)
      if (written === savedQueues) return
      savedQueues = written
      yield* queuesFile.write(queues)
    })

    /** How many saves were asked (`save`), and up to which one the files hold what they asked. */
    let savesAsked = 0
    let savesDone = 0
    /** One write of the files at a time. */
    const saving = yield* Semaphore.make(1)

    /**
     * Saves the sessions as they now are: once it is done, the files hold this state or a later
     * one. The saves asked while one writes are made by one write, of the latest state: a burst of
     * changes (many sessions waking together) writes the files a few times, not once per change,
     * each of them whole.
     */
    const save = Effect.suspend(() => {
      const mine = ++savesAsked
      return saving.withPermits(1)(
        Effect.suspend(() => {
          // A write that began after this save was asked holds its state already.
          if (savesDone >= mine) return Effect.void
          const upTo = savesAsked
          return Effect.andThen(
            writeFiles,
            Effect.sync(() => {
              savesDone = Math.max(savesDone, upTo)
            }),
          )
        }),
      )
    })

    /** Shows and saves the sessions as they now are, the latest first. */
    const publish = Effect.gen(function* () {
      yield* SubscriptionRef.set(
        list,
        latestFirst().map(({ session }) => session),
      )
      yield* save
    })

    const update = (one: Held, patch: Partial<Session>) =>
      Effect.suspend(() => {
        one.session = new Session({ ...one.session, ...patch })
        return publish
      })

    /**
     * What `one` shows of its queue: its messages, and whether they wait for my word. An empty
     * queue waits for nothing: the mark goes with its last message.
     */
    const queueShown = (one: Held) => {
      if (one.queue.length === 0) one.kept = false
      return { queued: [...one.queue, ...one.later], queueKept: one.kept }
    }

    /** What `one` shows as waiting for the person, from its waits. */
    const pendingOf = (one: Held) =>
      [...one.waits.values()].flatMap(({ wait }) => {
        const shown = shownOf(wait)
        return shown === null ? [] : [shown]
      })

    /** Its requests as they now stand; while a turn runs, `waiting` as long as one waits. */
    const syncPending = (one: Held) =>
      Effect.suspend(() => {
        const pending = pendingOf(one)
        return update(one, {
          pending,
          ...(one.turn
            ? { status: pending.length > 0 ? "waiting" : "running" }
            : one.session.status === "waiting" || one.session.status === "idle"
              ? { status: restingStatus(pending, "idle") }
              : {}),
        })
      })

    const append = (one: Held, event: SessionEvent, rebuilt = false) =>
      Effect.gen(function* () {
        const entry = new SessionEntry({
          seq: one.entries.length + 1,
          at: yield* Clock.currentTimeMillis,
          event,
          ...(rebuilt ? { rebuilt: true as const } : {}),
        })
        one.entries.push(entry)
        one.receipts.add(entry)
        const before = { lastWords: one.session.lastWords, lastTool: one.session.lastTool }
        const last = foldLastOfTurn(before, event)
        // Shown with the session's next publish: a turn's text and tool calls never write the file alone.
        if (last !== before) one.session = new Session({ ...one.session, ...last })
        // A live turn's end, and only that: what was read back has no end to tell. Set before the
        // entry goes out, so that whoever waits for the end of the turn reads the right summary.
        if (event._tag === "TurnFinished" && !rebuilt) {
          one.session = new Session({ ...one.session, receipt: one.receipts.summary() })
        }
        yield* PubSub.publish(one.feed, entry)
        yield* PubSub.publish(events, { sessionId: one.session.id, entry })
      })

    const find = (id: string) =>
      Effect.suspend(() => {
        const one = held.get(id)
        return one === undefined
          ? Effect.fail(refused(SessionsMessages.text("unknown", { id })))
          : Effect.succeed(one)
      })

    /**
     * Tells the person about the session `one` (`SessionNotices`): one notice per session, its
     * latest state; one about a request points at its card. A `silent` session (of a child run)
     * says nothing: its run's parent speaks for it.
     */
    const notify = (
      one: Held,
      kind: SessionNoticeKind,
      level: SessionNoticeLevel,
      request?: PermissionRequest,
    ) =>
      one.spec.silent === true ? Effect.void : notices.notify(one.session, kind, level, request)

    const hold = (
      session: Session,
      spec: SessionSpec,
      known: boolean,
      parked: ReadonlyArray<PermissionRequest> = [],
      cut = 0,
      sleepNote: string | null = null,
    ) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const words = yield* receiptChecks.of(session.cwd)
        const one: Held = {
          session,
          spec,
          entries: [],
          receipts: receiptBook({ folder: session.cwd, known: words }),
          known: words,
          feed: yield* PubSub.unbounded<SessionEntry>(),
          draft: yield* makeDraftCell(scope),
          slashCommands: yield* SubscriptionRef.make<ReadonlyArray<SessionSlashCommand> | null>(
            null,
          ),
          load: Effect.void,
          process: null,
          turn: false,
          turnEnded: null,
          leaving: null,
          queue: [],
          later: [],
          kept: false,
          waits: new Map(
            parked.map((request) => [
              request.id,
              { wait: parkedAt(request, request.parkedAt ?? now), answer: null, armed: false },
            ]),
          ),
          idleSince: now,
          stopping: false,
          calls: new Map(),
          running: new Map(),
          reloads: new Map(),
          refused: null,
          resumedFrom: null,
          resuming: false,
          cut,
          sleepNote,
          turnFrom: now,
          lowered: null,
          letters: new Map(),
          passes: new Map(),
          offers: new Map(),
          gated: new Map(),
          gateLock: yield* Semaphore.make(1),
        }
        // What Claude Code keeps of it, for a session that started before this Daive did.
        if (!known) {
          one.load = yield* Effect.cached(
            claude.transcript(session.id, session.cwd).pipe(
              Effect.flatMap((past) =>
                Effect.forEach(past, (event) => append(one, event, true), { discard: true }),
              ),
              Effect.catch((error) =>
                Effect.flatMap(outside(error.message), (reason) =>
                  append(
                    one,
                    new SessionNotice({
                      level: "error",
                      text: SessionsMessages.text("transcriptUnreadable", { reason }),
                    }),
                  ),
                ),
              ),
              // What waits for the person shows again where the conversation stops.
              Effect.andThen(
                Effect.suspend(() =>
                  Effect.forEach(
                    pendingOf(one),
                    (request) => append(one, new PermissionAsked({ request })),
                    { discard: true },
                  ),
                ),
              ),
              Effect.andThen(
                Effect.suspend(() => {
                  if (session.status === "interrupted") {
                    return append(
                      one,
                      new SessionNotice({
                        level: "info",
                        text: SessionsMessages.text("interruptedByRestart"),
                      }),
                    )
                  }
                  // A turn the restart found paused, and still is: it says until when again.
                  const pause = one.session.pause ?? null
                  return pause === null
                    ? Effect.void
                    : append(
                        one,
                        new SessionNotice({
                          level: "info",
                          text: SessionsMessages.text("quotaPaused", { until: pause.until }),
                        }),
                      )
                }),
              ),
              // Tasks a restart cut, which Claude Code no longer reports: said until my next message.
              Effect.andThen(
                Effect.suspend(() =>
                  one.cut === 0
                    ? Effect.void
                    : append(
                        one,
                        new SessionNotice({
                          level: "info",
                          text: SessionsMessages.text("tasksCutByRestart", { count: one.cut }),
                        }),
                      ),
                ),
              ),
            ),
          )
        }
        held.set(session.id, one)
        return one
      })

    /** Denies what `one` still asks live: its process is closing. */
    const denyAsks = (one: Held) =>
      Effect.forEach(
        [...one.waits.values()],
        ({ answer }) =>
          answer === null
            ? Effect.void
            : Deferred.succeed(answer, new Deny({ reason: MODEL_TEXTS.closed })),
        { discard: true },
      )

    /**
     * Closes the process of `one`, if it has one. Its turn, if any, is the caller's to end. What
     * lived in it ends with it: `me` when I meant to close it, `closed` otherwise.
     */
    const closeProcess = (one: Held, cause: "me" | "closed" = "closed") =>
      Effect.gen(function* () {
        const process = one.process
        if (process === null) return
        one.process = null
        yield* denyAsks(one)
        yield* Scope.close(process.scope, Exit.void)
        yield* taskBooks.close(one.session.id, cause)
        // What ran in its background ended with it, and nothing slows down a process that is gone.
        yield* update(one, { live: false, background: 0, delay: null })
      })

    /** Gives the answered waits of `one` to the turn that starts: it ends them. */
    const arm = (one: Held) => {
      for (const waiting of one.waits.values()) {
        if (waiting.wait._tag === "Answered") waiting.armed = true
      }
      // A pass is for the turn that starts: it ends with it.
      for (const pass of one.passes.values()) pass.armed = true
    }

    /** Drops what the turn that ended held without Claude asking it again. */
    const disarm = (one: Held) => {
      for (const [id, waiting] of one.waits) {
        if (waiting.armed && waiting.wait._tag === "Answered") one.waits.delete(id)
      }
      for (const [key, pass] of one.passes) if (pass.armed) one.passes.delete(key)
      one.offers.clear()
    }

    /**
     * The passes of the message I typed, `message`, for the turn it starts: one per key of a
     * subagent offered to `one` that it names (`@agent-<key>`, a whole word), on my text alone,
     * before a letter is put before it. Armed at once: they end with this turn. Nothing for a
     * message that is not mine (`QueuedMessage.mine`).
     */
    const armMine = (one: Held, message: QueuedMessage | undefined) =>
      Effect.gen(function* () {
        if (message?.mine !== true || subagentsPort === null || one.spec.subagents !== true) return
        const offered = yield* subagentsPort.offered(one.session, one.spec)
        const keys = mentionedKeysOf(
          message.text,
          offered.map((it) => it.key),
        )
        for (const key of keys) one.passes.set(key, { prompt: null, armed: true })
      })

    /** Claude's sleep in `one` ends without its wake-up, and the conversation says why. */
    const endSleep = (one: Held, why: SleepCancelledWhy) =>
      Effect.gen(function* () {
        const sleep = one.session.sleep ?? null
        if (sleep === null) return
        one.sleepNote = null
        yield* update(one, { sleep: null })
        yield* append(one, new SleepCancelled({ id: sleep.id, why }))
      })

    /** Ends the turn of `one`: nothing is under way, and whoever waited for that is told. */
    const endTurn = (one: Held, ended: "idle" | "failed", stopped = false) =>
      Effect.gen(function* () {
        // A sleep the turn armed and did not fall into: its turn was cut.
        if (one.session.sleep?.state === "armed") {
          yield* endSleep(one, stopped ? "stopped" : ended === "failed" ? "failed" : "cancelled")
        }
        one.turn = false
        one.stopping = false
        one.resumedFrom = null
        disarm(one)
        one.idleSince = yield* Clock.currentTimeMillis
        yield* one.draft.offer(null)
        if (one.turnEnded !== null) yield* Deferred.succeed(one.turnEnded, undefined)
        one.turnEnded = null
        const pending = pendingOf(one)
        yield* update(one, {
          status: restingStatus(pending, ended),
          pending,
          ...queueShown(one),
          pause: null,
          delay: null,
          updatedAt: one.idleSince,
          stoppedAt: stopped ? one.idleSince : null,
        })
        // Its place is free: what waits for one is looked at again.
        yield* wake
      })

    /**
     * Ends the turn of `one` on a failure of Daive's own (`why`): its end says why, as Claude
     * Code's own error would (the kind of a run reads it, `agent` as `Failed`), then it ends failed.
     */
    const failTurn = (one: Held, why: Text) =>
      Effect.gen(function* () {
        const error = yield* redactor.scrub(sentences.render(why, "en"))
        yield* append(one, new TurnFinished({ error, costUsd: null, durationMs: null }))
        keepAfterFailure(one)
        yield* endTurn(one, "failed")
      })

    /**
     * What waited for a turn of `one` that failed: a session of no run keeps it for my word
     * (`kept`); a run's session drops it, its kind decides what comes next.
     */
    const keepAfterFailure = (one: Held) => {
      if (one.session.run !== null) one.queue = []
      else if (one.queue.length > 0) one.kept = true
    }

    /** Marks `one` as having read what comes from outside: its writes ask at each call. */
    const markOutside = (one: Held) =>
      one.session.readOutside ? Effect.void : update(one, { readOutside: true })

    /**
     * The one door of my actions as subagents of `one` (`SubagentGate`), none without the catalog:
     * a test of the sessions alone offers none.
     */
    const subagentGate =
      subagentsPort === null
        ? null
        : makeSubagentGate<Held>(subagentsPort, markOutside, (one, info, alone) =>
            Effect.gen(function* () {
              // Once per target until I write: the next letter about it offers it on a card.
              const used = [...new Set([...(one.session.aloneUsed ?? []), ...alone.uses])]
              yield* update(one, { aloneUsed: used })
              yield* append(
                one,
                new SessionNotice({
                  level: "info",
                  text: SessionsMessages.text("subagentAlone", {
                    label: info.label,
                    event: alone.event,
                  }),
                }),
              )
            }),
          )

    /**
     * What the letters `letters` that leave in the turn of `one` offer: each card of the turn says
     * the event it came after; an offer that starts alone gets a pass for this turn, unless it
     * already started alone for these events since my last message, or a pass is there already.
     */
    const armLetters = (one: Held, letters: ReadonlyArray<Letter>) => {
      const used = new Set(one.session.aloneUsed ?? [])
      for (const letter of letters) {
        for (const offer of letter.offers ?? []) {
          one.offers.set(offer.key, offer)
          if (offer.start !== "alone" || one.passes.has(offer.key)) continue
          const uses = offer.uses.filter((use) => !used.has(use))
          if (uses.length === 0) continue
          one.passes.set(offer.key, {
            prompt: null,
            armed: true,
            alone: { uses, event: offer.event },
          })
        }
      }
    }

    /** Its card shows that the subagent of `request` is gone: my yes is refused. */
    const markGone = (one: Held, requestId: string) =>
      Effect.gen(function* () {
        const waiting = one.waits.get(requestId)
        const draft = waiting?.wait.request.subagent
        if (waiting === undefined || draft === undefined || draft.gone) return
        const request = new PermissionRequest({
          ...waiting.wait.request,
          subagent: { ...draft, gone: true },
        })
        waiting.wait = { ...waiting.wait, request } as Wait
        yield* syncPending(one)
      })

    /**
     * My answer to the card of a subagent of `one`. Live: my yes goes on with the task as the card
     * shows it, rendered now (refused, and the card says so, once it is gone); my no with my reason.
     * Parked: no wait holds it, since Claude would write its call again: my yes gives a pass with
     * my task and tells Claude to call it again, my no tells it to go on without.
     */
    const answerSubagent = (
      one: Held,
      requestId: string,
      waiting: Waiting,
      decision: PermissionDecision,
      gate: NonNullable<typeof subagentGate>,
    ) =>
      Effect.gen(function* () {
        const request = waiting.wait.request
        const gone = (refusal: Refused) =>
          Effect.andThen(markGone(one, requestId), Effect.fail(refusal))
        if (waiting.answer !== null) {
          const answer = waiting.answer
          const outcome: AskOutcome =
            decision._tag === "Deny"
              ? gate.declined(decision.reason)
              : yield* gate
                  .allowed(
                    one,
                    request,
                    waiting.toolUse ?? request.id,
                    decision._tag === "Allow" ? decision.prompt : undefined,
                  )
                  .pipe(Effect.catch(gone))
          waiting.mine = decision
          return yield* Deferred.succeed(answer, outcome)
        }
        const text = yield* gate.answerParked(one, request, decision).pipe(Effect.catch(gone))
        one.waits.delete(requestId)
        yield* append(
          one,
          new PermissionAnswered({ requestId, allowed: decision._tag !== "Deny", decision }),
        )
        yield* syncPending(one)
        // My answer: Claude reads it at once, never behind a place.
        yield* sendTo(one, text, { now: true })
      })

    /** Asks the person what the process of `one` leaves to one, until they answer or it parks. */
    const ask =
      (one: Held) =>
      (raw: PermissionRequest): Effect.Effect<AskOutcome> =>
        Effect.gen(function* () {
          // A call of one of my actions as a subagent: its card shows the task Claude gives it.
          const given =
            subagentGate === null || raw.tool !== AGENT_TOOL
              ? raw
              : yield* subagentGate.draftOf(one, raw).pipe(Effect.orElseSucceed(() => raw))
          const now = yield* Clock.currentTimeMillis
          // What `sessions.json` kept of a request parked before a restart is scrubbed: Claude's
          // call is matched against it scrubbed too. Claude Code is answered on its own input.
          const kept = scrubbedRequest(given, yield* redactor.scrubber)
          const same = (request: PermissionRequest) =>
            sameCall(request, given) || sameCall(request, kept)
          // Answered once it parked: Claude asks it again, and gets the answer at once.
          for (const [id, waiting] of one.waits) {
            const decision = decisionFor(waiting.wait, given) ?? decisionFor(waiting.wait, kept)
            if (decision === undefined) continue
            one.waits.delete(id)
            yield* syncPending(one)
            return decision
          }
          // Parked, and asked again before anyone answered: the same card, live again. A launch
          // card only by its own call (a restart asks it again): my yes to a parked one launches
          // on its own, and a call made again is a new card, answered under its own id.
          let id = given.id
          for (const [parkedId, waiting] of one.waits) {
            if (
              (given.launch === undefined || parkedId === given.id) &&
              waiting.wait._tag === "Parked" &&
              same(waiting.wait.request)
            ) {
              id = parkedId
              one.waits.delete(parkedId)
            }
          }
          const answer = yield* Deferred.make<AskOutcome>()
          const { parkAfterMinutes } = (yield* preferences.get).sessions
          // A launch card parks early enough for the call that asked it to end in time.
          const after =
            given.launch === undefined
              ? parkAfterMinutes * 60_000
              : Math.min(parkAfterMinutes * 60_000, LAUNCH_PARK_MS)
          const wait = asked(new PermissionRequest({ ...given, id }), now, after)
          const waiting: Waiting = { wait, answer, armed: false, toolUse: raw.id }
          one.waits.set(id, waiting)
          const revived = id !== given.id
          if (!revived) yield* append(one, new PermissionAsked({ request: wait.request }))
          yield* syncPending(one)
          if (!revived) yield* notify(one, "waiting", "attention", wait.request)
          return yield* Deferred.await(answer).pipe(
            // However it ends but parked, answered or cut by the end of the turn, it no longer
            // waits; as Daive stops, it stays as it is, kept parked.
            Effect.onExit((exit) =>
              Effect.gen(function* () {
                if (stopping) return
                if (Exit.isSuccess(exit) && exit.value._tag === "Parked") return
                if (one.waits.get(id) !== waiting) return
                // My answer acts on it: it goes when that ends (`settle`).
                if (waiting.wait._tag === "Settling") return
                one.waits.delete(id)
                const given = Exit.isSuccess(exit) ? exit.value : undefined
                // What I answered, when Claude Code got it otherwise (a subagent's rendered task).
                const decision = waiting.mine ?? (given?._tag === "AllowWith" ? new Allow() : given)
                yield* append(
                  one,
                  new PermissionAnswered({
                    requestId: id,
                    allowed: decision !== undefined && decision._tag !== "Deny",
                    ...(decision === undefined || decision._tag === "Parked" ? {} : { decision }),
                  }),
                )
                yield* syncPending(one)
              }),
            ),
          )
        })

    /**
     * What Claude Code asks permission for in a dry run (`grant.shadow`): kept for the run it
     * belongs to (`WouldDos`), on disk, then told no. Never a card: nothing it asks is done.
     * Only the requests of Claude Code come here; the cards of Daive's own tools keep `ask`.
     */
    const heldAsk =
      (one: Held) =>
      (given: PermissionRequest): Effect.Effect<AskOutcome> =>
        Effect.gen(function* () {
          const run = one.session.run
          if (run !== null) {
            yield* wouldDos.hold({
              run,
              session: one.session.id,
              door: "claude",
              name: given.tool,
              preview: null,
              input: given.input,
              at: yield* Clock.currentTimeMillis,
            })
          }
          return new Deny({ reason: SESSION_MODEL_TEXTS.heldAsk })
        })

    /** Parks what `one` asks past its delay (Settings › Sessions): its turn is told no, the card stays. */
    const parkDue = (one: Held, now: number) =>
      Effect.gen(function* () {
        let parked = false
        for (const waiting of one.waits.values()) {
          if (waiting.wait._tag !== "Asked" || waiting.wait.parksAt > now) continue
          const next = step(waiting.wait, { _tag: "Tick", now })
          if (next === null) continue
          waiting.wait = next
          const answer = waiting.answer
          waiting.answer = null
          parked = true
          if (answer !== null) yield* Deferred.succeed(answer, PARKED)
        }
        if (!parked) return
        yield* append(
          one,
          new SessionNotice({ level: "info", text: SessionsMessages.text("parked") }),
        )
        yield* syncPending(one)
      })

    /** The result `value` the session `one` declared, as the session keeps it. */
    const declare = (one: Held, value: unknown) =>
      Effect.gen(function* () {
        const record = Schema.decodeUnknownOption(Schema.JsonObject)(value)
        if (Option.isNone(record)) {
          return yield* append(
            one,
            new SessionNotice({ level: "error", text: SessionsMessages.text("resultUnreadable") }),
          )
        }
        const verdict = Option.getOrNull(
          Schema.decodeUnknownOption(RunResult)(boundedResultOf(record.value)),
        )
        const data = Option.getOrElse(
          Schema.decodeUnknownOption(Schema.JsonObject)(record.value.data),
          () => ({}),
        )
        const result: DeclaredResult = { verdict, data, at: yield* Clock.currentTimeMillis }
        yield* append(one, new ResultDeclared({ verdict, data }))
        yield* update(one, { result })
      })

    /**
     * A call of the tool `name` of `owner` in `one`, with the rules of `Permissions.ts`: timed,
     * its log kept, and able to call another tool of the session through the same rules
     * (`SessionCall.callTool`), which is `nested`. An outer call that Claude Code made gives
     * its `toolUseId`: its duration and log wait there for its result.
     */
    const callOf = (
      one: Held,
      name: string,
      owner: string,
      args: unknown,
      at: { readonly toolUseId?: string | undefined; readonly nested: boolean },
    ): Effect.Effect<unknown, { readonly message: string }> =>
      // A call into its owner's code: counted, so that the owner is not swapped under it, and
      // held while it is swapped. Its tool is looked up by name now: a process opened before a
      // swap calls the handler of the version that runs, never one of a closed scope.
      gate.within(
        owner,
        { kind: "call", label: name, href: `/sessions/${one.session.id}` },
        Effect.suspend(() => callNow(one, name, args, at)),
      )

    /** The call of `callOf`, once in its owner's gate: the tool as it is registered now. */
    const callNow = (
      one: Held,
      name: string,
      args: unknown,
      at: { readonly toolUseId?: string | undefined; readonly nested: boolean },
    ): Effect.Effect<unknown, { readonly message: string }> =>
      Effect.gen(function* () {
        const registered = (yield* registry.registered).find((it) => it.name === name)
        // A tool the core gives the sessions I opened myself is none of another session's.
        if (registered === undefined || (registered.mine === true && !isMine(one.spec))) {
          return yield* Effect.fail({ message: SESSION_TOOL_TEXTS.notGiven(name) })
        }
        const tool: AnyTool = registered.tool
        const started = yield* Clock.currentTimeMillis
        let log = ""
        const call: SessionCall = {
          caller: "Session",
          session: one.session,
          ...(at.nested ? { nested: true } : {}),
          ...(at.toolUseId === undefined ? {} : { toolUse: at.toolUseId }),
          callTool: (inner, innerArgs) =>
            Effect.gen(function* () {
              const given = yield* registry.toolsFor(
                one.spec.tools ?? [],
                one.spec.daiveTools,
                isMine(one.spec),
              )
              const found = given.find((registered) => registered.name === inner)
              if (found === undefined) {
                return yield* Effect.fail({ message: SESSION_TOOL_TEXTS.notGiven(inner) })
              }
              return yield* callOf(one, inner, found.owner, innerArgs, { nested: true })
            }),
          log: (text) =>
            Effect.sync(() => {
              const next = log + text
              log = next.length > CALL_LOG_LIMIT ? next.slice(next.length - CALL_LOG_LIMIT) : next
            }),
        }
        const live = { name, backgrounded: false }
        if (at.toolUseId !== undefined) one.running.set(at.toolUseId, live)
        const keep = Effect.gen(function* () {
          const id = at.toolUseId
          if (id === undefined) return
          if (one.running.get(id) === live) one.running.delete(id)
          if (live.backgrounded) {
            // Claude Code went on without it: its end comes to Claude another way.
            yield* Effect.annotateCurrentSpan("tool.backgrounded", true)
            return
          }
          const durationMs = (yield* Clock.currentTimeMillis) - started
          one.calls.set(id, { durationMs, log: log === "" ? null : log })
        })
        return yield* (
          Schema.decodeUnknownEffect(tool.parameters)(args) as Effect.Effect<
            Schema.Struct.Type<Schema.Struct.Fields>,
            Schema.SchemaError
          >
        ).pipe(
          // A tool's parameters are plain data: decoding them needs no service.
          Effect.mapError((error) => ({ message: error.message })),
          Effect.flatMap((decoded) =>
            guarded({
              tool,
              mine: registered.mine === true,
              name: `mcp__daive__${name}`,
              args: decoded,
              call,
              requestId: crypto.randomUUID(),
              ask: ask(one),
              markOutside: Effect.suspend(() =>
                one.session.readOutside ? Effect.void : update(one, { readOutside: true }),
              ),
              hold: ({ preview, input }) =>
                Effect.gen(function* () {
                  const run = one.session.run
                  if (run === null) return
                  yield* wouldDos.hold({
                    run,
                    session: one.session.id,
                    door: "tool",
                    name: `${registered.owner}.${tool.name}`,
                    preview,
                    input,
                    at: yield* Clock.currentTimeMillis,
                  })
                }),
            }),
          ),
          Effect.onExit(() => keep),
          // A call of a Daive tool is a span: its session and its tool, by name only.
          Effect.withSpan(SPAN_NAMES.toolCall, {
            attributes: {
              [SPAN_ATTRIBUTES.session]: one.session.id,
              [SPAN_ATTRIBUTES.tool]: name,
              "tool.nested": at.nested,
            },
          }),
        )
      })

    /** The tool `registered` as the process of `one` gets it: confirmed and marked as it must. */
    const bound =
      (one: Held) =>
      ({ name, owner, tool }: RegisteredTool): BoundTool => ({
        name,
        description: tool.description,
        parameters: tool.parameters,
        call: (args, at) =>
          callOf(one, name, owner, args, { toolUseId: at?.toolUseId, nested: false }),
      })

    /** Starts the next queued message of `one`, if one waits; whether it did. */
    const nextQueued = (one: Held, process: Process) =>
      Effect.gen(function* () {
        // It waits for my word: nothing leaves.
        if (one.kept) return false
        const next = Queue.next(one.queue)
        if (next === null) return false
        one.queue = next.rest
        arm(one)
        yield* armMine(one, next.message)
        yield* append(one, new UserMessage({ text: next.message.text }))
        yield* process.conversation.send(next.message.text)
        yield* update(one, { status: "running", ...queueShown(one) })
        return true
      })

    /**
     * A turn Claude Code started by itself, without a message (a task of its background ended):
     * it works until that turn ends, as on a message, and what I send meanwhile waits for it.
     */
    const selfStarted = (one: Held) =>
      Effect.gen(function* () {
        one.turn = true
        one.turnEnded = yield* Deferred.make<void>()
        one.turnFrom = yield* Clock.currentTimeMillis
        yield* update(one, {
          status: pendingOf(one).length > 0 ? "waiting" : "running",
          stoppedAt: null,
          updatedAt: yield* Clock.currentTimeMillis,
        })
        // It takes a place without waiting for one: those that wait are told.
        yield* wake
      })

    /** `one` is no longer slowed down by `kind`, if it was. */
    const clearDelay = (one: Held, kind: SessionDelay["_tag"]) =>
      Effect.suspend(() =>
        one.session.delay?._tag === kind ? update(one, { delay: null }) : Effect.void,
      )

    /**
     * The line of a report of a task of `one` (`TaskEnded`): why Claude goes on by itself. Its
     * texts come from Claude or a command: scrubbed, then cut.
     */
    const reportTask = (one: Held, report: TaskReport) =>
      Effect.gen(function* () {
        const scrub = yield* redactor.scrubber
        const text = (value: string, limit: number) => scrub(value).slice(0, limit)
        yield* append(
          one,
          new TaskEnded({
            ...report,
            label: text(report.label, SESSION_TASK_LIMITS.label),
            summary:
              report.summary === null ? null : text(report.summary, SESSION_TASK_LIMITS.summary),
          }),
        )
      })

    /**
     * The process of `one` runs `count` tasks in the background now. While one runs, it works:
     * never closed, and a turn that ended meanwhile tells me it finished once they all ended.
     */
    const backgroundChanged = (one: Held, count: number) =>
      Effect.gen(function* () {
        if (count === (one.session.background ?? 0)) return
        // It works on nothing from the end of its last task on: its place may be free.
        if (count === 0) one.idleSince = yield* Clock.currentTimeMillis
        yield* update(one, { background: count })
        if (count === 0) yield* wake
        if (count > 0 || one.turn || one.session.status !== "idle") return
        // I stopped it myself, or a quiet session: nothing to tell me.
        if ((one.session.stoppedAt ?? null) !== null || one.spec.quiet === true) return
        yield* notify(one, "finished", "success")
      })

    /**
     * What a turn Claude Code refused for want of quota becomes: its time from the event, or from
     * the windows of my plan (read now, at most `REFUSAL_QUOTA_SECONDS`; a failed read tells none).
     */
    const decideRefusal = (refused: TurnRefused, previous: TurnPause | null) =>
      Effect.gen(function* () {
        const known = eventResetOf(refused, yield* Clock.currentTimeMillis) !== null
        const windows = known
          ? []
          : yield* quota.read.pipe(
              Effect.timeoutOption(`${REFUSAL_QUOTA_SECONDS} seconds`),
              Effect.map(Option.getOrElse((): ReadonlyArray<QuotaWindow> => [])),
              Effect.orElseSucceed((): ReadonlyArray<QuotaWindow> => []),
            )
        return afterRefusal(refused, windows, previous, yield* Clock.currentTimeMillis)
      })

    /**
     * The turn of `one` waits for the limit to reset, its status still `running`. Its cost is
     * counted, but no `TurnFinished` is told: the turn did not end, and the next one carries the
     * session's total. Queued messages stay queued, and a request I answered stays answered. Its
     * process closes, and with it its place, unless tasks run in its background.
     */
    const pauseTurn = (one: Held, process: Process, pause: TurnPause, costUsd: number) =>
      Effect.gen(function* () {
        const previous = one.session.pause ?? one.resumedFrom ?? null
        const now = yield* Clock.currentTimeMillis
        one.resumedFrom = null
        yield* one.draft.offer(null)
        const closing = one.process === process && !worksInBackground(one.session)
        // Its place is given back in the same breath: who sees the pause sees no process.
        yield* update(one, {
          pause,
          delay: null,
          costUsd,
          updatedAt: now,
          ...(closing ? { live: false } : {}),
        })
        yield* append(
          one,
          new SessionNotice({
            level: "info",
            text:
              previous === null
                ? SessionsMessages.text("quotaPaused", { until: pause.until })
                : SessionsMessages.text("quotaStillRefused", { at: now, until: pause.until }),
          }),
        )
        // "Try now" may have taken the process meanwhile: it is not closed under its feet.
        if (closing && !one.resuming && one.process === process) yield* closeProcess(one)
        // A paused turn takes no place.
        yield* wake
      })

    /**
     * The net under the gate: a task of `one` that runs one of Daive's keys without the gate's
     * decision on its call, or whose thread does not start with the task Daive gave it, is stopped,
     * the log says so, and the conversation tells me.
     */
    const watchSubagent = (
      one: Held,
      process: Process,
      started: Extract<ConversationEvent, { readonly _tag: "TaskStarted" }>,
    ) =>
      Effect.gen(function* () {
        const key = started.agentType
        if (key === null || process.shadowed.has(key)) return
        const offered = process.subagents.find((it) => it.key === key)
        if (offered === undefined) return
        const stop = Effect.gen(function* () {
          yield* Effect.ignore(process.conversation.stopTask(started.task))
          yield* Effect.logWarning(`[daive] subagent ${key} started without the gate`)
          yield* append(
            one,
            new SessionNotice({
              level: "error",
              text: SessionsMessages.text("subagentUnstarted", { label: offered.look.label }),
            }),
          )
        })
        if (started.toolUse === null || !one.gated.has(started.toolUse)) return yield* stop
        // Through the gate: its thread must start with what Daive gave it, once it is written.
        const firstOf = claude.thread(one.session.id, one.session.cwd, started.task).pipe(
          Effect.map((thread) => {
            const first = thread?.find((entry) => entry._tag === "UserMessage")
            return first === undefined ? null : first.text
          }),
          Effect.orElseSucceed(() => null),
        )
        const check = Effect.gen(function* () {
          for (let tries = 0; tries < THREAD_TRIES; tries++) {
            const first = yield* firstOf
            if (first !== null) {
              if (!first.trimStart().startsWith("<daive-agent")) yield* stop
              return
            }
            yield* Effect.sleep(THREAD_PAUSE)
          }
        })
        yield* Effect.forkIn(check, scope)
      })

    /** What the process of `one` tells, as it comes. */
    const handle = (one: Held, process: Process, event: ConversationEvent) =>
      Effect.gen(function* () {
        if (!one.turn && one.process === process && IN_TURN.has(event._tag)) {
          yield* selfStarted(one)
        }
        // Claude wrote or called something: a paused turn goes on (a task of its background woke
        // it), and the pause the turn came from is behind it.
        if (
          one.process === process &&
          (event._tag === "AssistantText" ||
            event._tag === "AssistantThinking" ||
            event._tag === "ToolUse")
        ) {
          one.resumedFrom = null
          // What slowed it down is behind it too.
          if ((one.session.pause ?? null) !== null || (one.session.delay ?? null) !== null) {
            yield* update(one, { pause: null, delay: null })
          }
        }
        switch (event._tag) {
          case "TurnRefused":
            one.refused = event
            return
          case "ConversationStarted":
            if (event.model !== one.session.model) yield* update(one, { model: event.model })
            return
          case "ConversationDraft":
            return yield* one.draft.offer({
              block: event.block,
              text: event.text,
              at: yield* Clock.currentTimeMillis,
            })
          case "StructuredOutput":
            return yield* declare(one, event.value)
          case "ContextMeasured": {
            const context = contextAfter(one.session.context, event)
            return context === null ? undefined : yield* update(one, { context })
          }
          case "ContextWindows": {
            const context = withWindow(one.session.context, event.windows)
            return context === null ? undefined : yield* update(one, { context })
          }
          case "SlashCommandsChanged":
            return yield* SubscriptionRef.set(one.slashCommands, event.slashCommands)
          case "TaskStarted":
          case "TaskProgressed":
          case "TaskChanged":
          case "TaskReported":
          case "TasksRunning":
          case "TaskCalled":
          case "TaskAnswered":
          case "CallAnswered":
          case "TaskRetrying": {
            // Kept in the session's book, which counts what runs in the background. Its reports
            // go in the conversation before what follows: Claude goes on after them.
            const applied = yield* taskBooks.apply(one.session.id, event)
            if (event._tag === "TaskStarted") yield* watchSubagent(one, process, event)
            if (event._tag === "TaskAnswered") {
              // A subagent's call of a tool of Daive is answered here, never by a `ToolResult`:
              // what Daive kept of it for the result goes with it.
              one.calls.delete(event.toolUse)
              one.reloads.delete(event.toolUse)
            }
            yield* Effect.forEach(applied.reports, (report) => reportTask(one, report), {
              discard: true,
            })
            return yield* backgroundChanged(one, applied.background)
          }
          // What slows the session down is the session's, not the conversation's; what Claude
          // Code made of the conversation is a notice in it.
          case "Compacting": {
            if (event.error !== null) {
              yield* append(
                one,
                new SessionNotice({
                  level: "error",
                  text: SessionsMessages.text("compactFailed", {
                    error: yield* outside(cleanOutput(event.error)),
                  }),
                }),
              )
            }
            const now = yield* Clock.currentTimeMillis
            if (event.on) return yield* update(one, { delay: { _tag: "Compacting", since: now } })
            return yield* clearDelay(one, "Compacting")
          }
          case "Compacted":
            yield* append(
              one,
              new SessionNotice({
                level: "info",
                text:
                  event.before === null || event.after === null
                    ? SessionsMessages.text("compactedPlain")
                    : SessionsMessages.text("compacted", {
                        before: event.before,
                        after: event.after,
                      }),
              }),
            )
            return yield* clearDelay(one, "Compacting")
          case "Retrying": {
            const now = yield* Clock.currentTimeMillis
            return yield* update(one, {
              delay: {
                _tag: "Retrying",
                attempt: event.attempt,
                of: event.of,
                at: now + event.inMs,
                status: event.status,
              },
            })
          }
          case "TurnFinished":
            // What Claude still waited on in this turn ended with it, and so did what slowed it
            // down (shown with the next publish, which the end of the turn makes).
            yield* taskBooks.turnOver(one.session.id)
            if ((one.session.delay ?? null) !== null) {
              one.session = new Session({ ...one.session, delay: null })
            }
            break
          case "ToolResult": {
            yield* taskBooks.apply(one.session.id, event)
            yield* one.draft.offer(null)
            // A call of a tool of Daive: what it took and logged goes with its result; a write of
            // a plugin's file, what Daive did with it.
            // Its handler still runs: Claude Code sent the call to the background.
            const running = one.running.get(event.id)
            if (running !== undefined && !running.backgrounded) {
              running.backgrounded = true
              yield* Effect.logWarning(
                `[daive] ${running.name} went to the background before it answered`,
              ).pipe(Effect.annotateLogs({ [SPAN_ATTRIBUTES.session]: one.session.id }))
            }
            const details = one.calls.get(event.id)
            const reload = one.reloads.get(event.id)
            if (details === undefined && reload === undefined) return yield* append(one, event)
            one.calls.delete(event.id)
            one.reloads.delete(event.id)
            return yield* append(
              one,
              new ToolResult({
                ...event,
                ...(details === undefined ? {} : { details }),
                ...(reload === undefined ? {} : { reload }),
              }),
            )
          }
          case "ToolUse":
            yield* taskBooks.apply(one.session.id, event)
            yield* one.draft.offer(null)
            return yield* append(one, event)
          default:
            yield* one.draft.offer(null)
            return yield* append(one, event)
        }
        // The SDK's own total: the session's grows from it, counted once after a resume.
        // From an adapter, `costUsd` is the process's total: `reportedUsd` only tells a crash's zero.
        const reportedUsd =
          event.reportedUsd !== undefined
            ? event.reportedUsd
            : event.costUsd !== null && event.costUsd > 0
              ? event.costUsd
              : null
        const counted = totalAfter(process, one.session.costUsd, reportedUsd)
        process.continues = counted.continues
        const costUsd = counted.total
        // Refused for want of quota: the turn waits for the reset, unless it cannot say until when.
        const refused = one.refused
        one.refused = null
        let after: AfterRefusal | null = null
        if (refused !== null && !one.stopping) {
          after = yield* decideRefusal(refused, one.session.pause ?? one.resumedFrom ?? null)
          // The reading of the limits took a while: Stop may have ended the turn meanwhile.
          if (one.process !== process || !one.turn) return
        }
        // Stopped by the person: no failure of its own, whatever Claude Code says of the cut.
        const stopped = one.stopping
        if (after !== null && after._tag === "Pause" && !stopped) {
          return yield* pauseTurn(one, process, after.pause, costUsd)
        }
        one.resumedFrom = null
        // Claude Code's own words: scrubbed before they become a literal (conversation, run).
        const error = event.error === null || stopped ? null : yield* redactor.scrub(event.error)
        // Claude called `sleep_until` in this turn: it falls asleep now, unless the turn says not.
        const armed = one.session.sleep?.state === "armed" ? one.session.sleep : null
        const fell: SleepAfterTurn | null =
          armed === null
            ? null
            : sleepAfterTurn(
                armed,
                {
                  queued: one.queue.length > 0,
                  failed: error !== null,
                  stopped,
                  background: worksInBackground(one.session),
                },
                yield* Clock.currentTimeMillis,
              )
        yield* one.draft.offer(null)
        yield* append(
          one,
          new TurnFinished({
            ...event,
            error,
            costUsd,
            reportedUsd,
            ...(stopped ? { stopped: true } : {}),
            ...(fell?._tag === "Sleep" ? { asleep: true as const } : {}),
          }),
        )
        one.session = new Session({ ...one.session, costUsd })
        disarm(one)
        if (fell?._tag === "Cancel") yield* endSleep(one, fell.why)
        if (fell?._tag === "Sleep") {
          // Its process closes at once: its place is free, and nothing of Claude Code starts a turn
          // by itself. No notice that it finished: it sleeps.
          if (one.process === process) yield* closeProcess(one)
          one.session = new Session({ ...one.session, sleep: fell.sleep })
          return yield* endTurn(one, "idle")
        }
        // Claude's words come first; what Daive says of it is a notice after them.
        if (after !== null && after._tag === "Fail" && !stopped) {
          yield* append(
            one,
            new SessionNotice({
              level: "error",
              text:
                after.why === "unknownReset"
                  ? SessionsMessages.text("quotaUnknownReset")
                  : SessionsMessages.text("quotaGaveUp", { tries: REFUSALS_AT_MOST }),
            }),
          )
        }
        // What waited for this turn starts the next one, unless it failed in a session of no run:
        // that waits for my word. Stopped, it ends: Send now starts its message after it.
        if (error !== null && one.session.run === null) keepAfterFailure(one)
        else if (!stopped && (yield* nextQueued(one, process))) return
        yield* endTurn(one, error === null ? "idle" : "failed", stopped)
        // I stopped it myself: nothing to tell me.
        if (one.session.status === "waiting" || stopped) return
        if (error !== null) return yield* notify(one, "failed", "error")
        // A quiet session (one sent the same message again and again) tells only what waits for
        // me or fails. One whose tasks still run in the background tells once they ended.
        if (one.spec.quiet !== true && !worksInBackground(one.session)) {
          yield* notify(one, "finished", "success")
        }
      })

    /** Reads what `process` tells until it exits; if it exits by itself, says so. */
    const follow = (one: Held, process: Process) =>
      process.conversation.events.pipe(
        Stream.runForEach((event) => handle(one, process, event)),
        Effect.exit,
        Effect.flatMap((exit) =>
          Effect.gen(function* () {
            // Closed by Daive, which already said what there was to say.
            if (one.process !== process) return
            yield* closeProcess(one)
            if (!one.turn) return
            const reason = Exit.isFailure(exit)
              ? Option.getOrUndefined(Exit.findErrorOption(exit))?.message
              : undefined
            if (reason === undefined) {
              yield* failTurn(one, SessionsMessages.text("processExited"))
            } else {
              // Claude Code's own words, as for an error it reports at the end of a turn.
              yield* append(
                one,
                new TurnFinished({
                  error: yield* redactor.scrub(reason),
                  costUsd: null,
                  durationMs: null,
                }),
              )
              keepAfterFailure(one)
              yield* endTurn(one, "failed")
            }
            yield* notify(one, "failed", "error")
          }),
        ),
      )

    /**
     * Closes the process idle the longest once `Preferences.sessions.atOnce` are open. When all
     * work, the new one opens beside them (a turn that never waits), up to `PROCESSES_AT_MOST`.
     */
    const makeRoom = Effect.gen(function* () {
      const { atOnce } = (yield* preferences.get).sessions
      const open = [...held.values()].filter((one) => one.process !== null)
      if (open.length < atOnce) return
      const chosen = idlest(
        open.map((one) => ({
          one,
          working: processWorks({ turn: one.turn, background: one.session.background ?? 0 }),
          idleSince: one.idleSince,
        })),
      )
      if (chosen !== null) return yield* closeProcess(chosen.one)
      if (open.length >= PROCESSES_AT_MOST) {
        return yield* refused(SessionsMessages.text("tooManyProcesses", { max: PROCESSES_AT_MOST }))
      }
    })

    /** My actions `one` is offered as subagents now: none without the catalog. */
    const offeredTo = (one: Held) =>
      subagentsPort === null || one.spec.subagents !== true
        ? Effect.succeed<ReadonlyArray<OfferedSubagent>>([])
        : subagentsPort.offered(one.session, one.spec)

    /**
     * What a process of `one` is opened with. Unless the session is `isolated`, Claude Code reads
     * the configuration of the folder it runs in, as the CLI does: the person's user settings, the
     * project's and the local ones (no `settingSources` is passed). In a worktree, the project's
     * and the local ones are its workspace's own folder's, never the branch's; a worktree whose
     * workspace is gone is refused. Daive adds its tools, the Claude Code plugin folders of the
     * active plugins, the plugins' rules and the redirects of Claude Code's own tools.
     */
    const requestOf = (
      one: Held,
      offered: ReadonlyArray<OfferedSubagent>,
    ): Effect.Effect<ConversationRequest, Refused> =>
      Effect.gen(function* () {
        const { session, spec } = one
        // A dry run reads none of my settings: no command I allowed for good may run in it.
        const dryRun = session.grant.shadow
        const isolated = spec.isolated === true || dryRun
        const configRoot =
          session.worktree === null
            ? undefined
            : session.workspace === null
              ? yield* refused(SessionsMessages.text("worktreeWithoutWorkspace"))
              : (yield* workspaces.get(session.workspace)).path
        const action = spec.action
        // What the session's spec keeps it from, then what plugins keep every session from.
        const reach = reachPort === null ? null : yield* reachPort.of(session)
        const disallowed = [
          ...(spec.disallowedTools ?? []),
          ...(yield* registry.rules),
          ...(reach?.edits === null ? EDITING_TOOLS : []),
        ]
        // The core's `sleep_until` only to a session that may sleep, with its line of instructions.
        const sleeps = canSleepOf(spec)
        const given = (yield* registry.toolsFor(
          [...(spec.tools ?? []), ...(reach?.tools ?? [])],
          spec.daiveTools,
          isMine(spec),
        )).filter((tool) => sleeps || tool.name !== SLEEP_TOOL_NAME)
        // Claude Code's own tools Daive does better, read with the tools of Daive it has.
        const redirects = yield* registry.redirects(new Set(given.map((tool) => tool.name)))
        // A worktree Daive prepared: its variables, and what Claude is told of it (its ports).
        const prepared = session.worktree === null ? null : yield* preparation.given(session.cwd)
        const told = prepared?.told ?? null
        // My actions as subagents, behind the gate, with their line of instructions.
        const gate = subagentGate
        const gated = offered.length > 0 && gate !== null
        const hints = [
          ...(given.some((tool) => tool.name === SLEEP_TOOL_NAME)
            ? [SESSION_MODEL_TEXTS.sleepHint]
            : []),
          ...(told === null ? [] : [SESSION_MODEL_TEXTS.worktree(told)]),
          ...(gated ? [SUBAGENT_TEXTS.hint] : []),
        ]
        const instructions =
          hints.length === 0
            ? spec.instructions
            : [spec.instructions, ...hints]
                .filter((line) => line !== undefined && line !== "")
                .join("\n\n")
        const env = prepared?.env ?? {}
        return {
          cwd: session.cwd,
          sessionId: session.id,
          resume: session.started,
          title: session.title,
          model: spec.model,
          effort: session.effort ?? undefined,
          maxTurns: spec.maxTurns,
          result: spec.result,
          permissionMode: dryRun
            ? dryRunModeOf(one.lowered ?? session.permissionMode)
            : (one.lowered ?? session.permissionMode),
          instructions,
          ...(action === undefined ? {} : { action }),
          ...(spec.origin === undefined
            ? {}
            : { origin: { plugin: spec.origin.plugin, kind: spec.origin.kind } }),
          tools: given.map(bound(one)),
          ...(spec.builtinTools === undefined ? {} : { builtinTools: spec.builtinTools }),
          ...(disallowed.length === 0 ? {} : { disallowedTools: [...new Set(disallowed)] }),
          ...(redirects.length === 0 ? {} : { redirects }),
          // The Claude Code plugin folders the active plugins ship, unless isolated.
          plugins: isolated ? [] : yield* registry.claudePlugins,
          ...(isolated ? { isolated: true } : {}),
          ...(configRoot === undefined ? {} : { configRoot }),
          ...(Object.keys(env).length === 0 ? {} : { env }),
          // Stopping a turn stops the turn alone: its tasks of the background go on.
          perTaskStopAffordance: true,
          // In a dry run, what Claude Code asks is held and refused; the cards of Daive's own
          // tools keep `ask` (`callOf`), which `guarded` holds before any card when they write.
          ask: dryRun ? heldAsk(one) : ask(one),
          afterWrite: afterWrite(one),
          ...(reachPort === null || reach === null
            ? {}
            : {
                // Asked again at each call, on the session of now (it may have read outside since).
                reach: Effect.map(
                  Effect.suspend(() => reachPort.of(one.session)),
                  (now) => ({ reads: now?.reads ?? [], edits: now?.edits ?? [] }),
                ),
              }),
          ...(gated
            ? {
                subagents: offered.map(({ key, look }) => ({ key, look })),
                gate: (call: AgentCall) => gate.gate(one, call),
              }
            : {}),
        } satisfies ConversationRequest
      })

    /**
     * What Claude reads once it wrote `file` in `one`: what Daive did with it (the swap of the
     * plugin it belongs to), kept for the call's result to carry; nothing for any other file.
     */
    const afterWrite =
      (one: Held) =>
      (file: string, toolUseId: string): Effect.Effect<string | null> =>
        Effect.gen(function* () {
          const note = yield* writeNotes.noteOf(file, yield* Clock.currentTimeMillis)
          if (note === null) return null
          one.reloads.set(toolUseId, note)
          return reloadLineOf(note, yield* Clock.currentTimeMillis)
        })

    /**
     * Reads what its folder and I call checks again (`ReceiptChecks`): when it changed, a new book
     * reads the conversation again, and the summary a row keeps follows. Called as a turn takes its
     * process, so a script added to `package.json`, or a command I added in Settings, counts from
     * the next turn on.
     */
    const renewReceipts = (one: Held) =>
      Effect.gen(function* () {
        const known = yield* receiptChecks.of(one.session.cwd)
        if (JSON.stringify(known) === JSON.stringify(one.known)) return
        one.known = known
        one.receipts = receiptBook({ folder: one.session.cwd, known })
        for (const entry of one.entries) one.receipts.add(entry)
        if (one.session.receipt === null) return
        const receipt = one.receipts.summary()
        if (JSON.stringify(receipt) !== JSON.stringify(one.session.receipt)) {
          yield* update(one, { receipt })
        }
      })

    const openProcess = (one: Held) =>
      Effect.gen(function* () {
        // A plugin being swapped has no tools now: the process waits for them, 5 s at most.
        yield* gate.settled
        yield* makeRoom
        const processScope = yield* Scope.make()
        // Read before the request: a change in between makes the next turn open it again.
        const revision = yield* registry.revision
        const offered = yield* offeredTo(one)
        const request = yield* requestOf(one, offered)
        const conversation = yield* claude.open(request).pipe(
          Scope.provide(processScope),
          Effect.onError(() => Scope.close(processScope, Exit.void)),
          Effect.catch((error: ClaudeCodeError) => Effect.flip(refusedAs(error.message))),
        )
        const given = request.subagents === undefined ? [] : offered
        // Which definition Claude Code runs under each key: one of the same name shadows Daive's.
        // Unread, none is shadowed: the gate judges each call of Daive's keys, and asks me.
        const agents =
          given.length === 0
            ? []
            : Option.getOrElse(
                yield* conversation.agents.pipe(
                  Effect.timeoutOption(`${AGENTS_SECONDS} seconds`),
                  Effect.orElseSucceed(() => Option.none<ReadonlyArray<KnownAgent>>()),
                ),
                () => null,
              )
        const shadowed = agents === null ? new Set<string>() : shadowedOf(given, agents)
        const process: Process = {
          conversation,
          request,
          scope: processScope,
          costBefore: one.session.costUsd,
          continues: null,
          revision,
          subagents: given,
          shadowed,
          offeredDigest: offeredDigest(given, shadowed),
        }
        one.process = process
        // A process that opens tells its tasks again, from none.
        yield* taskBooks.open(one.session.id, {
          stopTask: conversation.stopTask,
          background: conversation.background,
          taskOutput: conversation.taskOutput,
        })
        // In the scope of the service, not the process's: it closes the process once it exited.
        yield* Effect.forkIn(
          follow(one, process).pipe(
            Effect.annotateLogs({ owner: "core.sessions", session: one.session.id }),
          ),
          scope,
        )
        return process
      })

    /**
     * The process of `one`, idle, if it is still up to date: one opened before a tool or a Claude
     * Code plugin folder came or went is closed, so that the next one opens with them, resuming
     * the same conversation.
     */
    const freshProcess = (one: Held) =>
      Effect.gen(function* () {
        yield* renewReceipts(one)
        const process = one.process
        if (process === null) return null
        const offered = subagentGate === null ? [] : yield* offeredTo(one)
        if (
          process.revision === (yield* registry.revision) &&
          offeredDigest(offered, process.shadowed) === process.offeredDigest
        ) {
          return process
        }
        // Tasks still run in its background, which closing it would end: kept as it is.
        if (worksInBackground(one.session)) return process
        yield* closeProcess(one)
        return null
      })

    /**
     * Starts a turn of `one` on `text`, which enters the conversation: from now on it takes its
     * place. Its process is opened and told by `openAndSend`, out of the gate.
     */
    const beginTurn = (one: Held, text: string) =>
      Effect.gen(function* () {
        yield* append(one, new UserMessage({ text }))
        one.turn = true
        one.turnEnded = yield* Deferred.make<void>()
        one.leaving = yield* Deferred.make<void>()
        one.turnFrom = yield* Clock.currentTimeMillis
        arm(one)
        yield* update(one, {
          status: pendingOf(one).length > 0 ? "waiting" : "running",
          ...queueShown(one),
          awaitsPlace: null,
          stoppedAt: null,
          updatedAt: yield* Clock.currentTimeMillis,
        })
      })

    /** Opens the process of the turn `one` began (or keeps its own), and sends it `text`. */
    const openAndSend = (one: Held, text: string) => {
      const { leaving } = one
      return Effect.gen(function* () {
        // A first turn: what begins with it (the review's start) runs while the process opens,
        // and Claude reads the message once both are done, or after 5 s.
        const begins =
          firstTurn === null || one.session.started
            ? Effect.void
            : firstTurn
                .begins(one.session)
                .pipe(Effect.timeoutOption(FIRST_TURN_WAIT), Effect.asVoid)
        const [process] = yield* Effect.all(
          [
            Effect.flatMap(freshProcess(one), (found) =>
              found === null ? openProcess(one) : Effect.succeed(found),
            ),
            begins,
          ],
          { concurrency: 2 },
        )
        yield* process.conversation.send(text)
        yield* update(one, {
          status: pendingOf(one).length > 0 ? "waiting" : "running",
          started: true,
          live: true,
          updatedAt: yield* Clock.currentTimeMillis,
        })
      }).pipe(
        Effect.tapError((error) => failTurn(one, error.message)),
        // A failure ended the turn: the next one may have begun already, and has its own.
        Effect.ensuring(
          Effect.suspend(() => {
            if (one.leaving === leaving) one.leaving = null
            return leaving === null ? Effect.void : Deferred.succeed(leaving, undefined)
          }),
        ),
      )
    }

    /**
     * Runs `begin`, which begins a turn and gives how it goes on (`null`: it began none), then
     * waits for that. The turn goes on by itself: whoever began it may be gone meanwhile (a run
     * paused, a page closed), and a turn begun that nobody carries on would never end.
     */
    const carriedOn = <E, E2>(begin: Effect.Effect<Effect.Effect<void, E> | null, E2>) =>
      Effect.uninterruptible(
        Effect.flatMap(begin, (goesOn) =>
          goesOn === null ? Effect.succeed(null) : Effect.forkIn(goesOn, scope),
        ),
      ).pipe(Effect.flatMap((fiber) => (fiber === null ? Effect.void : Fiber.join(fiber))))

    /** Takes the first message `one` queued, which its turn starts on. */
    const takeFirst = (one: Held): QueuedMessage | null => {
      const next = Queue.next(one.queue)
      if (next === null) return null
      one.queue = next.rest
      return next.message
    }

    /**
     * Whether the next turn of `one` waits for a place: its messages wait, not for my word, and no
     * turn is under way.
     */
    const awaitsPlace = (one: Held) => !one.turn && !one.kept && one.queue.length > 0

    /** How many sessions take a place now (`takesPlace`). */
    const workingNow = () =>
      [...held.values()].filter((one) =>
        takesPlace({
          turn: one.turn,
          paused: (one.session.pause ?? null) !== null,
          resuming: one.resuming,
          background: one.session.background ?? 0,
        }),
      ).length

    /**
     * A session I hold, opened by me: its paused turn resumes as my message would. One of a live
     * run waits for no place (`letThrough`); a plugin's outside a run leaves one free.
     */
    const heldByMe = (one: Held) => one.session.run === null && one.session.origin === null

    /** Whether `one` is due to wake up, and nothing else of it waits or works. */
    const wakesUp = (one: Held) =>
      !one.turn && one.queue.length === 0 && one.session.sleep?.state === "due"

    /**
     * Starts the turn `one` wakes up on, its message from its sleep and its note: the sleep is
     * over, and a turn more Daive opened alone is counted. `mine` ("Wake now") keeps the session's
     * mode; otherwise the turn opens in my default mode at most. `null` when it no longer sleeps.
     */
    const beginWake = (one: Held, mine: boolean) =>
      Effect.gen(function* () {
        // After a restart, what came before shows first: the wake-up is not read twice.
        yield* one.load
        const sleep = one.session.sleep ?? null
        if (sleep === null || !isSleeping(sleep)) return null
        const now = yield* Clock.currentTimeMillis
        // Woken by me while it slept: I am why. Overslept, its deadline still is.
        const wake: Wake =
          mine && sleep.state === "asleep" ? { _tag: "Me" } : (sleep.wake ?? { _tag: "Me" })
        const text = wakeMessageOf(sleep, one.sleepNote ?? "", wake, now)
        one.sleepNote = null
        one.lowered = mine ? null : modeAtMost(one.session.permissionMode, yield* defaultMode)
        one.session = new Session({
          ...one.session,
          sleep: null,
          wakesInARow: mine ? 0 : (one.session.wakesInARow ?? 0) + 1,
        })
        yield* beginTurn(one, text)
        // Lowered: said right after the wake-up message, which its card reads.
        if (one.lowered !== null && one.lowered !== one.session.permissionMode) {
          yield* append(
            one,
            new SessionNotice({ level: "info", text: SessionsMessages.text("wokeInDefaultMode") }),
          )
        }
        return text
      })

    /** What `one` shows of the letters it owes Claude (`Session.letters`): written when it changed. */
    const showLetters = (one: Held) =>
      Effect.suspend(() => {
        const shown = [...one.letters.values()]
          .map(({ letter }) => letter)
          .toSorted((a, b) => senderRank(a.key) - senderRank(b.key))
          .flatMap((letter): ReadonlyArray<WaitingLetter> => {
            const from = senderOf(letter.key)
            return from === "runs" || from === "events"
              ? [{ from, alone: letter.alone, text: letter.text }]
              : []
          })
        const was = one.session.letters ?? []
        const same =
          was.length === shown.length &&
          was.every(
            (it, i) =>
              it.from === shown[i]?.from &&
              it.alone === shown[i]?.alone &&
              it.text === shown[i]?.text,
          )
        return same ? Effect.void : update(one, { letters: shown })
      })

    /** The order the letters of one message leave in: the runs' first, then the events'. */
    const SENDERS: ReadonlyArray<string> = ["runs", "events"]
    const senderRank = (key: string) => {
      const at = SENDERS.indexOf(senderOf(key))
      return at < 0 ? SENDERS.length : at
    }

    /**
     * Whether a letter of `one` may leave in a turn of its own now: one is `alone`, and the session
     * is ready (started, no turn, nothing queued nor kept, not stopped by me, neither failed nor
     * interrupted, no request asked live, nothing in its background, neither asleep nor paused).
     */
    const lettersGoAlone = (one: Held) =>
      [...one.letters.values()].some(({ letter }) => letter.alone) &&
      one.session.started &&
      !one.turn &&
      one.queue.length === 0 &&
      !one.kept &&
      (one.session.stoppedAt ?? null) === null &&
      one.session.status !== "failed" &&
      one.session.status !== "interrupted" &&
      ![...one.waits.values()].some(({ wait }) => wait._tag === "Asked") &&
      (one.session.background ?? 0) === 0 &&
      (one.session.sleep ?? null) === null &&
      (one.session.pause ?? null) === null

    /**
     * Takes every letter of `one`, in order, and the message they leave in: before `mine` when it
     * is my message. The session is marked `readOutside` first when one of them is. `null`: none.
     */
    const takeLetters = (one: Held, mine: string) =>
      Effect.gen(function* () {
        if (one.letters.size === 0) return null
        const taken = [...one.letters.values()]
          .map(({ letter }) => letter)
          .toSorted((a, b) => senderRank(a.key) - senderRank(b.key))
        one.letters.clear()
        yield* showLetters(one)
        if (taken.some((letter) => letter.outside) && !one.session.readOutside) {
          yield* update(one, { readOutside: true })
        }
        return {
          text: lettersMessageOf(
            taken.map((letter) => letter.text),
            mine,
          ),
          letters: taken,
        }
      })

    /**
     * The letters `taken` of `one` left: each is told as sent. Its message failed to leave: they
     * are posted again, unless a newer one of the same sender came meanwhile.
     */
    const lettersLeft = (one: Held, taken: ReadonlyArray<Letter>, left: boolean) =>
      Effect.gen(function* () {
        if (!left) {
          const now = yield* Clock.currentTimeMillis
          for (const letter of taken) {
            const sender = senderOf(letter.key)
            if (!one.letters.has(sender)) one.letters.set(sender, { letter, at: now })
          }
          yield* showLetters(one)
          return
        }
        for (const letter of taken) {
          yield* PubSub.publish(sentLetters, { session: one.session.id, key: letter.key })
        }
      })

    /**
     * Starts the turn `one` takes for its letters alone: Daive opened it, so it opens in my default
     * mode at most, and counts as a turn more Daive opened alone. `null`: no letter is left.
     */
    const beginLetters = (one: Held) =>
      Effect.gen(function* () {
        const taken = yield* takeLetters(one, "")
        if (taken === null) return null
        one.lowered = modeAtMost(one.session.permissionMode, yield* defaultMode)
        one.session = new Session({
          ...one.session,
          wakesInARow: (one.session.wakesInARow ?? 0) + 1,
        })
        yield* beginTurn(one, taken.text)
        return taken
      })

    /**
     * The text my queued `message` of `one` starts its turn with: the letters of the session
     * before it, if any. A plugin's message carries none.
     */
    const withLetters = (one: Held, message: QueuedMessage) =>
      Effect.gen(function* () {
        if ((message.by ?? "me") !== "me") return { text: message.text, letters: [] }
        const taken = yield* takeLetters(one, message.text)
        return taken ?? { text: message.text, letters: [] }
      })

    /** A turn let through the gate: a message to send, or a paused turn to resume (`null`). */
    interface Admitted {
      readonly one: Held
      readonly text: string | null
      /** The letters it carries, told as sent once it left. */
      readonly letters?: ReadonlyArray<Letter>
      /** The queued message it starts on, whose mentions give passes if it is mine (`armMine`). */
      readonly message?: QueuedMessage
    }

    /**
     * Lets through what may start now, one after the other (`nextTurn`), then says to each session
     * that still waits how many work. `due`: the paused turns that may resume now. Within `turns`.
     */
    const letThrough = (due: ReadonlySet<string>) =>
      Effect.gen(function* () {
        const now = yield* preferences.get
        const { atOnce } = now.sessions
        // A wake of Claude is a start nobody launched: the pause of the automations holds it, and
        // so does their hold until a time.
        const paused = aloneHeldUntil(now.automations, yield* Clock.currentTimeMillis) !== null
        const admitted: Array<Admitted> = []
        // The paused turn of a live run's session waits for no place, as its body's turn: taken
        // now, so that what waits counts it. Once its run ended, its paused turn was stopped.
        for (const one of held.values()) {
          if (
            one.session.run !== null &&
            due.has(one.session.id) &&
            one.turn &&
            (one.session.pause ?? null) !== null &&
            !one.resuming
          ) {
            one.resuming = true
            admitted.push({ one, text: null })
          }
        }
        for (;;) {
          const waiting: Array<TurnWaiting> = []
          for (const one of held.values()) {
            const [first] = one.queue
            const pause = one.session.pause ?? null
            if (awaitsPlace(one) && first !== undefined) {
              const mine = one.queue.some((message) => (message.by ?? "me") === "me")
              waiting.push({ id: one.session.id, since: first.at, mine })
            } else if (due.has(one.session.id) && one.turn && pause !== null && !one.resuming) {
              waiting.push({ id: one.session.id, since: pause.since, mine: heldByMe(one) })
            } else if (!paused && wakesUp(one)) {
              // Never mine: one place is always left for me.
              const sleep = one.session.sleep
              if (sleep !== null && sleep !== undefined) {
                waiting.push({ id: one.session.id, since: dueAtOf(sleep), mine: false })
              }
            } else if (!paused && lettersGoAlone(one)) {
              // A start nobody launched, as a wake: never mine, and the pause holds it.
              const since = Math.min(...[...one.letters.values()].map(({ at }) => at))
              waiting.push({ id: one.session.id, since, mine: false })
            }
          }
          const id = nextTurn(waiting, workingNow(), atOnce)
          const one = id === null ? undefined : held.get(id)
          if (one === undefined) break
          if (awaitsPlace(one)) {
            const message = takeFirst(one)
            if (message === null) break
            const sent = yield* withLetters(one, message)
            yield* beginTurn(one, sent.text)
            admitted.push({ one, text: sent.text, letters: sent.letters, message })
          } else if (wakesUp(one)) {
            const text = yield* beginWake(one, false)
            if (text === null) break
            admitted.push({ one, text })
          } else if (lettersGoAlone(one)) {
            const taken = yield* beginLetters(one)
            if (taken === null) break
            admitted.push({ one, text: taken.text, letters: taken.letters })
          } else {
            // Taken now, so that the next one counts it: `resumeTaken` gives it back.
            one.resuming = true
            admitted.push({ one, text: null })
          }
        }
        const working = workingNow()
        for (const one of held.values()) {
          // What holds a due wake now: the pause, or the place kept for me.
          const sleep = one.session.sleep ?? null
          if (sleep !== null && wakesUp(one)) {
            const shown = heldAs(sleep, paused ? "paused" : "place")
            if (shown !== sleep) yield* update(one, { sleep: shown })
          }
          const [first] = one.queue
          const now =
            awaitsPlace(one) && first !== undefined ? { since: first.at, working, atOnce } : null
          const was = one.session.awaitsPlace ?? null
          const shown = one.session.queued
          if (
            (one.session.queueKept ?? false) === one.kept &&
            (now === was ||
              (now !== null &&
                was !== null &&
                now.since === was.since &&
                now.working === was.working &&
                now.atOnce === was.atOnce)) &&
            shown.length === one.queue.length + one.later.length &&
            shown.every(
              (message, i) =>
                message === (i < one.queue.length ? one.queue[i] : one.later[i - one.queue.length]),
            )
          ) {
            continue
          }
          yield* update(one, { awaitsPlace: now, ...queueShown(one) })
        }
        return admitted
      })

    /**
     * Goes on with what was let through: its process opens; a failure ends its turn, said there.
     * The letters it carries are told as sent once it left, posted again if it did not.
     */
    const goOn = ({ one, text, letters, message }: Admitted) =>
      text === null
        ? resumeTaken(one, true)
        : Effect.andThen(armMine(one, message), sendWith(one, text, letters ?? []))

    /** `openAndSend`, the letters `letters` told as sent once it left, kept again if it did not. */
    const sendWith = (one: Held, text: string, letters: ReadonlyArray<Letter>) =>
      letters.length === 0
        ? openAndSend(one, text)
        : Effect.suspend(() => {
            armLetters(one, letters)
            return openAndSend(one, text)
          }).pipe(Effect.onExit((exit) => lettersLeft(one, letters, Exit.isSuccess(exit))))

    /** Lets through what may start now, each going on by itself. */
    const drain = (due: ReadonlySet<string> = new Set()): Effect.Effect<void> =>
      Effect.gen(function* () {
        const admitted = yield* turns.withPermits(1)(letThrough(due))
        yield* Effect.forEach(admitted, (one) => Effect.forkIn(Effect.ignore(goOn(one)), scope), {
          discard: true,
        })
      }).pipe(Effect.uninterruptible)

    /** A place may have freed, or a message left: what waits is looked at again, apart. */
    const wake: Effect.Effect<void> = Effect.asVoid(Effect.forkIn(drain(), scope))

    /**
     * The session's own mode again, after turns Daive opened alone in a lowered one: told to its
     * process, if it has one, which says the mode in effect, written in the session.
     */
    const ownMode = (one: Held) =>
      Effect.gen(function* () {
        if (one.lowered === null) return
        one.lowered = null
        const process = one.process
        if (process === null) return
        const mode = yield* process.conversation
          .configure({ permissionMode: one.session.permissionMode })
          .pipe(Effect.orElseSucceed(() => undefined))
        if (mode !== undefined && mode !== one.session.permissionMode) {
          yield* update(one, { permissionMode: mode })
        }
      })

    /**
     * What a message sent as `text` says: every header of a plugin's labelled message it holds made
     * inert, then, for a plugin's labelled send alone, its envelope. The one door to a session's
     * queue (`sendTo`, `sendLater`), so that no text of mine, pasted or typed, nor any other text
     * Daive sends, is drawn as a plugin's line. Claude Code keeps it as sent, so a conversation
     * rebuilt from its transcript reads it the same.
     */
    const bodyOf = (text: string, label: Text | undefined): string => {
      const inert = inertPluginMessages(text)
      return label === undefined ? inert : pluginMessageOf(inert, label)
    }

    /**
     * Sends `text` to `one`: it starts a turn, or waits for the one under way, or for a place
     * (unless `now`). This send answers for its own turn: what it let through for another session
     * goes on by itself. Mine lifts the mark of a queue that waited for my word: what waited goes
     * first. A plugin's is not my word: it waits behind what was kept, until Send all, Send now or
     * my next message. One sent `now` (my answer's "continue", a live run's body) starts the turn
     * itself, and what waits stays as it is.
     */
    const sendTo = (one: Held, given: string, options?: SendOptions & { readonly mine?: true }) =>
      Effect.gen(function* () {
        yield* one.load
        const text = bodyOf(given, options?.label)
        // My message: what a restart cut is no longer said (published with what follows).
        one.cut = 0
        // A sleeping session answers me: its wake-up is cancelled, and Claude reads it first.
        const sleep = one.session.sleep ?? null
        const sent =
          sleep !== null && isSleeping(sleep) ? `${cancelledPrefixOf(sleep.id)}${text}` : text
        if (sleep !== null && isSleeping(sleep)) yield* endSleep(one, "wrote")
        if ((one.session.wakesInARow ?? 0) > 0) {
          one.session = new Session({ ...one.session, wakesInARow: 0 })
        }
        // What I typed: each offer may start alone again, once per target.
        if (options?.mine === true && (one.session.aloneUsed ?? []).length > 0) {
          one.session = new Session({ ...one.session, aloneUsed: [] })
        }
        yield* ownMode(one)
        const at = yield* Clock.currentTimeMillis
        const message: QueuedMessage = {
          id: crypto.randomUUID(),
          text: sent,
          at,
          ...(options?.by === "plugin" ? { by: "plugin" as const } : {}),
          // What I typed: its `@agent-` mentions give passes when its turn starts.
          ...(options?.mine === true ? { mine: true } : {}),
        }
        const now = options?.now === true
        yield* carriedOn(
          Effect.gen(function* () {
            const admitted = yield* turns.withPermits(1)(
              Effect.gen(function* () {
                if (one.turn || !now) {
                  one.queue = Queue.enqueue(one.queue, message)
                  if (!now && options?.by !== "plugin") one.kept = false
                }
                if (one.turn) {
                  yield* update(one, queueShown(one))
                  return []
                }
                if (!now) return yield* letThrough(new Set())
                yield* beginTurn(one, message.text)
                return [{ one, text: message.text }]
              }),
            )
            for (const other of admitted) {
              if (other.one !== one) yield* Effect.forkIn(Effect.ignore(goOn(other)), scope)
            }
            // Past the gate: those that wait are told how many work now.
            if (now && admitted.length > 0) yield* wake
            const own = admitted.find((it) => it.one === one)
            return own === undefined ? null : goOn(own)
          }),
        )
      })

    /**
     * "Send when…": my `text` waits in the queue of `one`, whatever it does, until what `request`
     * says happens (`releaseLater`). Nothing else of the session moves: a sleep goes on, and so
     * does the turn under way.
     */
    const sendLater = (one: Held, text: string, request: SendWhenRequest) =>
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis
        if (!sendWhenDeadlineOk(request.deadline, at)) {
          return yield* refused(
            SessionsMessages.text("sendWhenDeadline", {
              days: SLEEP_LIMITS.maxMinutes / 1_440,
            }),
          )
        }
        const message: QueuedMessage = {
          id: crypto.randomUUID(),
          text: bodyOf(text, undefined),
          at,
          when: sendWhenOf(request, at),
        }
        one.later = Queue.enqueue(one.later, message)
        yield* update(one, queueShown(one))
      })

    /**
     * What `cause` does to the message `id` that `one` keeps for later: it leaves, a message of
     * mine like any other (it cancels a sleep, and waits for the turn under way), or it expires
     * and tells me. Written in memory only before it leaves: Daive stopping meanwhile keeps it
     * waiting, and its alarm or its event rings again.
     */
    const releaseLater = (one: Held, id: string, cause: Wake) =>
      Effect.gen(function* () {
        const message = one.later.find((it) => it.id === id)
        if (message?.when === undefined) return
        const outcome = releaseOf(message.when, cause)
        if (outcome === null) return
        if (outcome === "expire") {
          const when = { ...message.when, expired: true }
          one.later = one.later.map((it) => (it.id === id ? { ...message, when } : it))
          yield* update(one, queueShown(one))
          return yield* notify(one, "expired", "attention")
        }
        one.later = one.later.filter((it) => it.id !== id)
        yield* Effect.forkIn(
          sendTo(one, message.text).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("A message sent when could not leave.", cause),
            ),
          ),
          scope,
        )
      })

    /** Takes the message `id` that `one` keeps for later out, without its condition; `null`: none. */
    const takeLater = (one: Held, id: string): QueuedMessage | null => {
      const message = one.later.find((it) => it.id === id)
      if (message === undefined) return null
      one.later = one.later.filter((it) => it.id !== id)
      const { when: _when, ...plain } = message
      return plain
    }

    /**
     * Start now (`start`), or in their turn: what `one` queued for a place, or kept for my word
     * (Send all), whose mark it lifts.
     */
    const releaseQueueOf = (one: Held, start: boolean) =>
      Effect.gen(function* () {
        if (one.queue.length === 0) return yield* refused(SessionsMessages.text("notQueued"))
        // What Claude Code kept of the conversation comes before what leaves now.
        yield* one.load
        if (one.kept) {
          one.kept = false
          yield* update(one, queueShown(one))
        }
        if (!start) return yield* drain()
        yield* startFirstNow(one)
      })

    /**
     * Starts the turn of `one` on its first queued message now, past the places; with `only`, only
     * if that message is still the first. Under way, they wait for its end, not for a place.
     */
    const startFirstNow = (one: Held, only?: string) =>
      carriedOn(
        Effect.gen(function* () {
          const begun = yield* turns.withPermits(1)(
            Effect.gen(function* () {
              if (one.turn) return null
              if (only !== undefined && one.queue[0]?.id !== only) return null
              const message = takeFirst(one)
              if (message === null) return null
              const sent = yield* withLetters(one, message)
              yield* beginTurn(one, sent.text)
              return { ...sent, one, message }
            }),
          )
          if (begun === null) return null
          // Those that still wait are told how many work now.
          yield* wake
          return goOn(begun)
        }),
      )

    /**
     * Send now: the message `id` of `one` goes first and lifts the mark of its queue; the turn under
     * way is stopped, the others staying queued, and it starts the next one, past the places.
     */
    const sendQueuedNow = (one: Held, id: string) =>
      Effect.gen(function* () {
        // One that waited for something to happen: it leaves now, as any other.
        const later = takeLater(one, id)
        if (later !== null) one.queue = Queue.enqueue(one.queue, later)
        const moved = Queue.move(one.queue, id, { _tag: "First" })
        if (moved === null) return yield* refused(SessionsMessages.text("notQueued"))
        yield* one.load
        one.queue = moved
        one.kept = false
        yield* update(one, queueShown(one))
        if (one.turn) yield* interruptTurn(one, true)
        // A place that freed may have let it through already: then it is no longer first.
        yield* startFirstNow(one, id)
      })

    /** Drops what waits for the turn of `one` to end, and says so. */
    const dropQueue = (one: Held) =>
      Effect.gen(function* () {
        const dropped = one.queue.length
        one.queue = []
        if (dropped === 0) return
        yield* update(one, queueShown(one))
        yield* append(
          one,
          new SessionNotice({
            level: "info",
            text: SessionsMessages.text("queueDropped", { count: dropped }),
          }),
        )
      })

    /**
     * Ends the turn under way of `one`, its queue dropped (unless `keep`: Send now), once its
     * message left if it did not yet; closes its process if it hangs.
     */
    const interruptTurn = (one: Held, keep = false) =>
      Effect.gen(function* () {
        // Asleep, due or overslept: stopping it cancels its wake-up.
        if (!one.turn && isSleeping(one.session.sleep)) return yield* endSleep(one, "stopped")
        const drop = keep ? Effect.void : dropQueue(one)
        // Paused for want of quota: its process is closed, or has nothing under way. Stopping it
        // ends the turn, stopped, whoever is opening the process to resume it.
        if (one.turn && (one.session.pause ?? null) !== null) {
          yield* drop
          yield* append(
            one,
            new TurnFinished({ error: null, costUsd: null, durationMs: null, stopped: true }),
          )
          return yield* endTurn(one, "idle", true)
        }
        const { turnEnded } = one
        if (!one.turn || turnEnded === null) return
        one.stopping = true
        yield* drop
        // Its message did not leave yet: Claude reads it first, as the conversation shows, then the
        // turn is stopped as any other. It may have ended meanwhile, its process failing to open.
        if (one.leaving !== null) yield* Deferred.await(one.leaving)
        const { process } = one
        if (one.turnEnded !== turnEnded || process === null) return
        yield* Effect.ignore(process.conversation.interrupt)
        // Claude Code ends the turn itself, most of the time. When it does not, its process
        // is closed: the next message opens another one on the same conversation.
        const ended = yield* Effect.timeoutOption(
          Deferred.await(turnEnded),
          `${INTERRUPT_SECONDS} seconds`,
        )
        if (Option.isSome(ended) || !one.turn) return
        yield* closeProcess(one)
        yield* append(
          one,
          new SessionNotice({ level: "info", text: SessionsMessages.text("processClosed") }),
        )
        yield* append(
          one,
          new TurnFinished({ error: null, costUsd: null, durationMs: null, stopped: true }),
        )
        yield* endTurn(one, "idle", true)
      })

    /**
     * Sends the paused turn of `one` again, once the limit reset: its process is opened (or kept),
     * and the first message that waited, else "continue", goes to it. No place: it stays paused.
     * The flag goes up before anything that waits, so that a second call leaves at once.
     */
    const resumePaused = (one: Held, quiet: boolean) =>
      Effect.suspend(() => {
        if (!one.turn || (one.session.pause ?? null) === null || one.resuming) return Effect.void
        one.resuming = true
        return resumeTaken(one, quiet)
      })

    /** `resumePaused`, its flag already up (the gate let it through): put down at its end. */
    const resumeTaken = (one: Held, quiet: boolean) =>
      Effect.gen(function* () {
        const pause = one.session.pause ?? null
        yield* Effect.gen(function* () {
          if (!one.turn || pause === null) return
          const process = (yield* freshProcess(one)) ?? (yield* openProcess(one))
          // The same pause still holds? Stop, or Claude woken by a task of its background, may have
          // passed while the process opened: nothing is sent then.
          if (!one.turn || !samePause(one.session.pause, pause)) {
            if (one.process === process && !one.turn && !worksInBackground(one.session)) {
              yield* closeProcess(one)
            }
            return
          }
          one.resumedFrom = pause
          yield* update(one, { pause: null, live: true })
          yield* append(
            one,
            new SessionNotice({ level: "info", text: SessionsMessages.text("quotaResumed") }),
          )
          // The first message that waited relaunches the turn: I may have changed my mind.
          if (yield* nextQueued(one, process)) return
          arm(one)
          yield* append(one, new UserMessage({ text: RESUME_MESSAGE }))
          yield* process.conversation.send(RESUME_MESSAGE)
          yield* update(one, {
            status: pendingOf(one).length > 0 ? "waiting" : "running",
            updatedAt: yield* Clock.currentTimeMillis,
          })
        }).pipe(
          // No place for its process: it stays paused, and the next pass tries again. What I ask
          // for myself ("Try now") is told why it did not go.
          Effect.catch((error: Refused) =>
            !quiet
              ? Effect.fail(error)
              : isTextKey(error.message) && error.message.key === "core.sessions.tooManyProcesses"
                ? Effect.void
                : Effect.logWarning("A paused turn could not resume.", error.message),
          ),
          Effect.ensuring(
            Effect.sync(() => {
              one.resuming = false
            }),
          ),
        )
      })

    /** "Try now": sends the paused turn of `one` before its time. Refused again, it stays paused. */
    const retryPaused = (one: Held) =>
      Effect.gen(function* () {
        if (!one.turn || (one.session.pause ?? null) === null) {
          return yield* refused(SessionsMessages.text("notPaused"))
        }
        yield* resumePaused(one, false)
      })

    /**
     * Resumes the paused turns whose limit reset a minute ago: a live run's at once, the others as
     * places free, mine first, then the oldest (`nextTurn`, with the messages that wait). None in
     * the first minute after a start (`afterStart`). What waits for a place is looked at again in
     * the same pass.
     */
    const resumeDue = (now: number) =>
      Effect.gen(function* () {
        const paused =
          now < startedAt + timing.afterStart
            ? []
            : [...held.values()].flatMap((one) => {
                const pause = one.session.pause ?? null
                return one.turn && pause !== null && !one.resuming
                  ? [{ id: one.session.id, mine: heldByMe(one), pause }]
                  : []
              })
        yield* drain(new Set(dueToResume(paused, now, timing.margin, timing.atMost)))
      }).pipe(
        // Noted, never the end of the loop that closes idle processes and parks requests.
        Effect.catchCause((cause) =>
          Effect.logWarning("The paused turns were not resumed.", cause),
        ),
      )

    /** Stops holding `one`. */
    const release = (one: Held) =>
      Effect.gen(function* () {
        yield* closeProcess(one, "me")
        yield* taskBooks.forget(one.session.id)
        held.delete(one.session.id)
        gone.set(one.session.id, one)
        yield* Effect.forkIn(
          Effect.delay(
            Effect.sync(() => {
              if (gone.get(one.session.id) === one) gone.delete(one.session.id)
            }),
            READ_AFTER,
          ),
          scope,
        )
        yield* PubSub.shutdown(one.feed)
        yield* publish
        yield* wake
      })

    // What the last Daive held. A session that was working was cut by the restart, unless it
    // waited on requests, which it kept parked, or for Claude's usage limit to reset: its turn
    // still waits, and goes on by itself, once the runs had the time to follow theirs again.
    for (const { session, spec, parked, cut, sleepNote } of (yield* file.read).sessions) {
      const pause = isUnderWay(session.status) ? (session.pause ?? null) : null
      // A sleep still armed: the restart cut its turn. One that sleeps, is due or overslept still
      // does, its deadline where it was; what held a due one is looked at again.
      const kept = session.sleep ?? null
      const sleep: SessionSleep | null =
        kept === null || kept.state === "armed" ? null : { ...kept, held: null }
      // Its queue is read apart, from `session-queues.json`, below.
      const one = yield* hold(
        new Session({
          ...session,
          status: statusAfterRestart(session.status, parked, pause !== null),
          queued: [],
          awaitsPlace: null,
          live: false,
          background: 0,
          pending: [],
          pause,
          delay: null,
          sleep,
        }),
        spec,
        !session.started,
        parked,
        // What ran in its background when the last Daive stopped: Daive never sees its end.
        (cut ?? 0) + (session.background ?? 0),
        sleep === null ? null : (sleepNote ?? ""),
      )
      if (pause !== null) {
        one.turn = true
        one.turnEnded = yield* Deferred.make<void>()
      }
    }
    // What a session of no run queued waits for my word: nothing leaves until I say so.
    const savedQueuesRead: SessionQueuesFile = yield* queuesFile.read
    for (const [id, saved] of Object.entries(savedQueuesRead.queues)) {
      const one = held.get(id)
      if (one === undefined || one.session.run !== null || saved.messages.length === 0) continue
      const messages = queuedOf(saved)
      // What waits for something to happen waits for it again; the rest waits for my word.
      one.queue = messages.filter((message) => !isConditional(message))
      one.later = messages.filter(isConditional)
      one.kept = one.queue.length > 0
    }
    for (const one of held.values())
      one.session = new Session({ ...one.session, pending: pendingOf(one), ...queueShown(one) })
    yield* publish

    // Processes that work on nothing are closed after a while: the next message opens one again.
    // Requests nobody answered in time park.
    yield* Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      for (const one of held.values()) {
        const { process, turn, idleSince } = one
        const background = one.session.background ?? 0
        if (process !== null && reapable({ turn, background, idleSince }, now)) {
          yield* closeProcess(one)
        }
        yield* parkDue(one, now)
      }
      yield* resumeDue(now)
    }).pipe(Effect.repeat(Schedule.spaced(timing.every)), Effect.forkScoped)

    // More places, or fewer, or the automations paused or resumed: what waits for one (a due
    // wake) is looked at again.
    yield* preferences.changes.pipe(
      Stream.map((now) => `${now.sessions.atOnce}:${now.automations.paused}`),
      Stream.changes,
      Stream.runForEach(() => drain()),
      Effect.forkScoped,
    )

    // As Daive stops, so do the processes it started; what waits is kept, parked.
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        stopping = true
        yield* Effect.ignore(publish)
        yield* Effect.forEach(
          [...held.values()],
          (one) => {
            const process = one.process
            one.process = null
            return process === null ? Effect.void : Scope.close(process.scope, Exit.void)
          },
          { discard: true },
        )
      }),
    )

    const sessions = HeldSessions.of({
      list: SubscriptionRef.get(list),
      changes: SubscriptionRef.changes(list),
      get: Effect.fn("sessions.HeldSessions.get")((id) =>
        Effect.map(find(id), (one) => one.session),
      ),

      opened: Effect.fn("sessions.HeldSessions.opened")((id) =>
        Effect.map(find(id), (one) => ({
          session: one.session,
          spec: one.spec,
          shadowed: one.process?.shadowed ?? new Set<string>(),
        })),
      ),

      create: Effect.fn("sessions.HeldSessions.create")(function* (given) {
        // A plugin may give a plain object: kept as the spec it describes, or refused.
        const spec = yield* Schema.decodeUnknownEffect(SessionSpec)(given).pipe(
          Effect.catch((error) => Effect.flip(refusedAs(error.message))),
        )
        const isFolder = yield* fs.stat(spec.cwd).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )
        if (!isFolder) {
          return yield* refused(SessionsMessages.text("folderMissing", { cwd: spec.cwd }))
        }
        yield* confinement.check(spec.cwd)
        const now = yield* Clock.currentTimeMillis
        const one = yield* hold(
          new Session({
            id: crypto.randomUUID(),
            title: spec.title ?? basename(spec.cwd),
            cwd: spec.cwd,
            status: "idle",
            model: spec.model ?? null,
            // A dry run's session asks before it acts: `default`, or `plan`.
            permissionMode: spec.grant.shadow
              ? dryRunModeOf(spec.permissionMode ?? (yield* defaultMode))
              : (spec.permissionMode ?? (yield* defaultMode)),
            origin: spec.origin ?? null,
            ...SESSION_DEFAULTS,
            effort: spec.effort ?? null,
            run: spec.run ?? null,
            workspace: spec.workspace ?? null,
            worktree: spec.worktree ?? null,
            readOutside: spec.readOutside ?? false,
            grant: spec.grant,
            ...(spec.result?.form === undefined
              ? {}
              : {
                  outputForm: { form: spec.result.form, specs: spec.result.outputs, version: null },
                }),
            createdAt: now,
            updatedAt: now,
            started: false,
            live: false,
            pending: [],
            costUsd: 0,
          }),
          spec,
          true,
        )
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, one.session.id)
        yield* publish
        return one.session
      }),

      take: Effect.fn("sessions.HeldSessions.take")(function* (id, given, costUsd) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const isFolder = yield* fs.stat(given.cwd).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )
        if (!isFolder) {
          return yield* refused(SessionsMessages.text("folderMissing", { cwd: given.cwd }))
        }
        yield* confinement.check(given.cwd)
        const asked = given.permissionMode ?? (yield* defaultMode)
        const opening = given.grant.shadow ? dryRunModeOf(asked) : asked
        const now = yield* Clock.currentTimeMillis
        const one = held.get(id)
        if (one === undefined) {
          const past = yield* claude
            .pastSession(id)
            .pipe(Effect.catch((error) => Effect.flip(refusedAs(error.message))))
          if (past === null) return yield* refused(SessionsMessages.text("takeGone"))
          const again = yield* hold(
            new Session({
              id,
              title: given.title ?? basename(given.cwd),
              cwd: given.cwd,
              status: "idle",
              model: given.model ?? null,
              permissionMode: opening,
              origin: given.origin ?? null,
              ...SESSION_DEFAULTS,
              effort: given.effort ?? null,
              run: given.run ?? null,
              workspace: given.workspace ?? null,
              worktree: given.worktree ?? null,
              readOutside: given.readOutside ?? false,
              grant: given.grant,
              ...(given.result?.form === undefined
                ? {}
                : {
                    outputForm: {
                      form: given.result.form,
                      specs: given.result.outputs,
                      version: null,
                    },
                  }),
              createdAt: now,
              updatedAt: now,
              started: true,
              live: false,
              pending: [],
              costUsd,
            }),
            given,
            false,
          )
          yield* publish
          return again.session
        }
        const was = one.session
        // The same authority: the mode it is in stays, one I changed by hand too.
        const same =
          was.grant.shadow === given.grant.shadow && was.grant.behind === given.grant.behind
        const permissionMode = same ? was.permissionMode : opening
        if (
          one.turn ||
          closeRefusal({ ...was, background: 0 }) !== null ||
          pendingOf(one).length > 0 ||
          isSleeping(was.sleep) ||
          one.queue.length + one.later.length > 0 ||
          // Closing its process would end them, and it may not go on under another authority.
          (worksInBackground(was) && !same)
        ) {
          return yield* refused(SessionsMessages.text("takeWhileWorking"))
        }
        // The next message opens a process with what the new run gives it.
        if (!worksInBackground(was)) yield* closeProcess(one)
        const { model: _model, effort: _effort, ...rest } = given
        one.spec = new SessionSpec({
          ...rest,
          ...(was.model === null ? {} : { model: was.model }),
          ...(was.effort === null ? {} : { effort: was.effort }),
          permissionMode,
        })
        yield* update(one, {
          run: given.run ?? null,
          origin: given.origin ?? null,
          grant: given.grant,
          permissionMode,
          readOutside: was.readOutside || (given.readOutside ?? false),
          updatedAt: now,
        })
        return one.session
      }),

      send: Effect.fn("sessions.HeldSessions.send")(function* (id, text, options) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        if (text.trim() === "") return yield* refused(SessionsMessages.text("emptyMessage"))
        yield* sendTo(one, text, options)
      }),

      sendMine: Effect.fn("sessions.HeldSessions.sendMine")(function* (id, text) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        if (text.trim() === "") return yield* refused(SessionsMessages.text("emptyMessage"))
        yield* sendTo(one, text, { mine: true })
      }),

      sendWhen: Effect.fn("sessions.HeldSessions.sendWhen")(function* (id, text, request) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        if (text.trim() === "") return yield* refused(SessionsMessages.text("emptyMessage"))
        yield* sendLater(one, text, request)
      }),

      release: Effect.fn("sessions.HeldSessions.release")(function* (id, message, cause) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = held.get(id)
        if (one === undefined) return
        yield* releaseLater(one, message, cause)
      }),

      releaseQueue: Effect.fn("sessions.HeldSessions.releaseQueue")(function* (id, start) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        yield* releaseQueueOf(yield* find(id), start)
      }),

      watch: (id) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const one = yield* find(id)
            yield* one.load
            // Subscribed before the entries are read: none is missed, and one read twice is
            // dropped by its place.
            const subscription = yield* PubSub.subscribe(one.feed)
            const replayed = [...one.entries]
            const last = replayed.at(-1)?.seq ?? 0
            return Stream.concat(
              Stream.fromIterable(replayed),
              Stream.filter(Stream.fromSubscription(subscription), (entry) => entry.seq > last),
            )
          }),
        ),

      entries: Effect.fn("sessions.HeldSessions.entries")(function* (id) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = held.get(id) ?? gone.get(id) ?? (yield* find(id))
        yield* one.load
        return [...one.entries]
      }),

      events: Stream.fromPubSub(events),

      inMemory: Effect.sync(() =>
        [...held.values()].map((one) => ({ sessionId: one.session.id, entries: [...one.entries] })),
      ),

      answer: Effect.fn("sessions.HeldSessions.answer")(function* (id, requestId, given) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        // What Claude Code kept comes first, then what this answer does.
        yield* one.load
        const waiting = one.waits.get(requestId)
        if (
          waiting === undefined ||
          waiting.wait._tag === "Answered" ||
          waiting.wait._tag === "Settling"
        ) {
          return yield* refused(SessionsMessages.text("notAsked"))
        }
        // A launch Claude asks for is answered by launching it (`AnswerLaunch`), on its card.
        if (waiting.wait.request.launch !== undefined) {
          return yield* refused(SessionsMessages.text("answerOnCard"))
        }
        const decision = normalized(waiting.wait.request, given)
        // A call of one of my actions as a subagent: its own answers.
        if (waiting.wait.request.subagent !== undefined && subagentGate !== null) {
          return yield* answerSubagent(one, requestId, waiting, decision, subagentGate)
        }
        if (waiting.answer !== null) return yield* Deferred.succeed(waiting.answer, decision)
        // Parked: the answer is held for Claude's same call, and the session resumes.
        const next = step(waiting.wait, { _tag: "Answer", decision })
        if (next === null) return
        waiting.wait = next
        yield* append(
          one,
          new PermissionAnswered({
            requestId,
            allowed: decision._tag !== "Deny",
            decision,
          }),
        )
        yield* syncPending(one)
        // My answer: Claude's same call gets it at once, never behind a place.
        yield* sendTo(one, RESUME_MESSAGE, { now: true })
      }),

      interrupt: Effect.fn("sessions.HeldSessions.interrupt")((id) =>
        Effect.flatMap(find(id), interruptTurn),
      ),

      halt: Effect.fn("sessions.HeldSessions.halt")(function* (id) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        yield* interruptTurn(one)
        // What still lives would go on in a folder nobody works in: its process closes, mine.
        const left = liveTasks(yield* taskBooks.book(id))
        if (left > 0 || (one.session.background ?? 0) > 0) yield* closeProcess(one, "me")
      }),

      remove: Effect.fn("sessions.HeldSessions.remove")((id) => Effect.flatMap(find(id), release)),

      past: Effect.fn("sessions.HeldSessions.past")((limit) =>
        claude
          .pastSessions(limit)
          .pipe(Effect.catch((error) => Effect.flip(refusedAs(error.message)))),
      ),

      resume: Effect.fn("sessions.HeldSessions.resume")(function* (id) {
        const already = held.get(id)
        if (already !== undefined) return already.session
        const past = yield* claude
          .pastSession(id)
          .pipe(Effect.catch((error) => Effect.flip(refusedAs(error.message))))
        if (past === null) return yield* refused(SessionsMessages.text("pastUnknown", { id }))
        if (past.cwd === null) return yield* refused(SessionsMessages.text("pastHasNoFolder"))
        yield* confinement.check(past.cwd)
        const now = yield* Clock.currentTimeMillis
        const title = resumedTitleOf(past.name, past.cwd, id)
        const one = yield* hold(
          new Session({
            id,
            title,
            cwd: past.cwd,
            status: "idle",
            model: null,
            permissionMode: yield* defaultMode,
            origin: null,
            ...SESSION_DEFAULTS,
            // I resume it, from the list of my past sessions.
            grant: ME_GRANT,
            createdAt: now,
            updatedAt: now,
            started: true,
            live: false,
            pending: [],
            costUsd: 0,
          }),
          new SessionSpec({ cwd: past.cwd, title, grant: ME_GRANT }),
          false,
        )
        yield* publish
        return one.session
      }),

      drafts: (id) => Stream.unwrap(Effect.map(find(id), (one) => one.draft.changes)),

      slashCommands: (id) =>
        Stream.unwrap(Effect.map(find(id), (one) => SubscriptionRef.changes(one.slashCommands))),

      setOptions: Effect.fn("sessions.HeldSessions.setOptions")(function* (
        id,
        options: SessionOptions,
      ) {
        const one = yield* find(id)
        // A dry run's mode was chosen with it: changed now, Claude could act without asking.
        if (
          one.session.grant.shadow &&
          options.permissionMode !== undefined &&
          options.permissionMode !== one.session.permissionMode
        ) {
          return yield* refused(SessionsMessages.text("dryRunMode"))
        }
        // The mode Claude Code is in, not the one asked: it may keep another.
        const permissionMode =
          one.process === null
            ? options.permissionMode
            : yield* one.process.conversation
                .configure(options)
                .pipe(Effect.catch((error) => Effect.flip(refusedAs(error.message))))
        const { model: _model, effort: _effort, ...kept } = one.spec
        const model = options.model === undefined ? one.spec.model : options.model
        const effort = options.effort === undefined ? one.spec.effort : options.effort
        one.spec = new SessionSpec({
          ...kept,
          ...(model === null || model === undefined ? {} : { model }),
          ...(effort === null || effort === undefined ? {} : { effort }),
          ...(permissionMode === undefined ? {} : { permissionMode }),
        })
        yield* update(one, {
          ...(options.model === undefined ? {} : { model: options.model }),
          ...(options.effort === undefined ? {} : { effort: options.effort }),
          ...(permissionMode === undefined ? {} : { permissionMode }),
        })
        return one.session
      }),

      editQueued: Effect.fn("sessions.HeldSessions.editQueued")(function* (id, message, text) {
        const one = yield* find(id)
        if (text.trim() === "") return yield* refused(SessionsMessages.text("emptyMessage"))
        const edited = Queue.edit(one.queue, message, text)
        const editedLater = edited === null ? Queue.edit(one.later, message, text) : null
        if (edited === null && editedLater === null) {
          return yield* refused(SessionsMessages.text("notQueued"))
        }
        if (edited !== null) one.queue = edited
        if (editedLater !== null) one.later = editedLater
        yield* update(one, queueShown(one))
      }),

      removeQueued: Effect.fn("sessions.HeldSessions.removeQueued")(function* (id, message) {
        const one = yield* find(id)
        if (takeLater(one, message) !== null) return yield* update(one, queueShown(one))
        const left = Queue.remove(one.queue, message)
        if (left === null) return yield* refused(SessionsMessages.text("notQueued"))
        one.queue = left
        yield* update(one, queueShown(one))
        // Nothing left to wait for a place: it no longer says it waits.
        if (left.length === 0) yield* wake
      }),

      moveQueued: Effect.fn("sessions.HeldSessions.moveQueued")(function* (
        id,
        message,
        to: MoveTo,
      ) {
        const one = yield* find(id)
        const moved = Queue.move(one.queue, message, to)
        if (moved === null) return yield* refused(SessionsMessages.text("queueChanged"))
        one.queue = moved
        yield* update(one, queueShown(one))
        // Its first message may have changed: what waits for a place says since when again.
        yield* wake
      }),

      sendQueuedNow: Effect.fn("sessions.HeldSessions.sendQueuedNow")(function* (id, message) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        yield* sendQueuedNow(yield* find(id), message)
      }),

      close: Effect.fn("sessions.HeldSessions.close")(function* (id, worktree) {
        const one = yield* find(id)
        if (one.turn || closeRefusal(one.session) !== null) {
          return yield* refused(SessionsMessages.text("closeWhileWorking"))
        }
        yield* closeProcess(one, "me")
        const link = one.session.worktree
        const workspace = one.session.workspace
        // Removed before the session goes: refused, the session stays, and says why.
        if (worktree === "remove" && link !== null && link.owned && workspace !== null) {
          yield* worktrees.remove(
            workspace,
            { path: link.path, branch: link.branch },
            { closing: one.session.id },
          )
        }
        yield* release(one)
      }),

      result: Effect.fn("sessions.HeldSessions.result")((id) =>
        Effect.map(find(id), (one) => Option.fromNullOr(one.session.result)),
      ),

      sleep: Effect.fn("sessions.HeldSessions.sleep")(function* (id, call) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        return yield* sleepIn(yield* find(id), call)
      }),

      wake: Effect.fn("sessions.HeldSessions.wake")(function* (id, sleepId, cause) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = held.get(id)
        if (one === undefined) return
        if (cause._tag === "Me") return yield* Effect.ignore(wakeNowOf(one))
        yield* wakeSleep(one, sleepId, cause)
      }),

      wakeNow: Effect.fn("sessions.HeldSessions.wakeNow")(function* (id) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        yield* wakeNowOf(yield* find(id))
      }),

      cancelSleep: Effect.fn("sessions.HeldSessions.cancelSleep")(function* (id) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        if ((one.session.sleep ?? null) === null) {
          return yield* refused(SessionsMessages.text("notAsleep"))
        }
        yield* endSleep(one, "cancelled")
      }),

      listened: Effect.fn("sessions.HeldSessions.listened")(function* (id, cursor) {
        const one = held.get(id)
        const was = one?.session.listenedTo
        if (one === undefined) return
        if (
          was !== undefined &&
          (was.at > cursor.at || (was.at === cursor.at && was.id === cursor.id))
        )
          return
        yield* update(one, { listenedTo: cursor })
      }),

      loseSleep: Effect.fn("sessions.HeldSessions.loseSleep")(function* (id, sleepId, lost) {
        const one = held.get(id)
        const sleep = one?.session.sleep ?? null
        if (one === undefined || sleep === null || sleep.id !== sleepId || sleep.lost === lost)
          return
        yield* update(one, { sleep: { ...sleep, lost } })
      }),

      relocate: Effect.fn("sessions.HeldSessions.relocate")(function* (id, cwd, origin) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        if (one.turn || worksInBackground(one.session)) {
          return yield* refused(SessionsMessages.text("relocateWhileWorking"))
        }
        const isFolder = yield* fs.stat(cwd).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )
        if (!isFolder) return yield* refused(SessionsMessages.text("folderMissing", { cwd }))
        yield* confinement.check(cwd)
        const from = one.session.cwd
        if (from !== cwd) {
          // Its process works in the old folder: the next message opens one in the new.
          yield* closeProcess(one)
          if (one.session.started) {
            yield* claude
              .relocate(id, from, cwd)
              .pipe(
                Effect.catch((error) =>
                  Effect.flatMap(outside(error.message), (reason) =>
                    Effect.fail(refused(SessionsMessages.text("relocateFailed", { reason }))),
                  ),
                ),
              )
          }
        }
        const moved =
          origin === undefined || one.session.origin === null
            ? one.session.origin
            : new SessionOrigin({
                ...one.session.origin,
                ...(origin.label === undefined ? {} : { label: origin.label }),
                ...(origin.href === undefined ? {} : { href: origin.href }),
              })
        const title = origin?.title?.trim() || undefined
        // Its folder tells a path relative or outside: a new book reads the conversation again.
        let receipt = one.session.receipt
        if (from !== cwd) {
          yield* one.load
          one.known = yield* receiptChecks.of(cwd)
          one.receipts = receiptBook({ folder: cwd, known: one.known })
          for (const entry of one.entries) one.receipts.add(entry)
          if (receipt !== null) receipt = one.receipts.summary()
        }
        one.spec = new SessionSpec({
          ...one.spec,
          cwd,
          ...(moved === null ? {} : { origin: moved }),
          ...(title === undefined ? {} : { title }),
        })
        yield* update(one, {
          cwd,
          origin: moved,
          receipt,
          ...(title === undefined ? {} : { title }),
          updatedAt: yield* Clock.currentTimeMillis,
        })
        return one.session
      }),
    })

    const requests = SessionRequests.of({
      // Typed by the service: what `act` gives and fails with goes through as it is.
      settle: Effect.fn("sessions.SessionRequests.settle")(function* (
        id: string,
        card: string,
        act: (asked: {
          readonly request: PermissionRequest
          readonly live: boolean
        }) => Effect.Effect<unknown, unknown>,
        decide: (value: unknown) => PermissionDecision,
      ) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = yield* find(id)
        yield* one.load
        // Read and taken with no yield between: a second answer finds it settling.
        const waiting = one.waits.get(card)
        const taken = waiting === undefined ? null : settling(waiting.wait)
        if (waiting === undefined || taken === null || taken._tag !== "Settling") {
          return yield* refused(SessionsMessages.text("notAsked"))
        }
        waiting.wait = taken
        yield* syncPending(one)
        const done = yield* Effect.exit(
          act({ request: taken.request, live: waiting.answer !== null }),
        )
        if (Exit.isFailure(done)) {
          // Answerable again, as it was, unless something else ended it meanwhile.
          if (one.waits.get(card) === waiting && waiting.wait._tag === "Settling") {
            waiting.wait = taken.from
            yield* syncPending(one)
          }
          return yield* done
        }
        const decision = decide(done.value)
        const answer = waiting.answer
        waiting.answer = null
        if (one.waits.get(card) === waiting) one.waits.delete(card)
        yield* append(
          one,
          new PermissionAnswered({
            requestId: card,
            allowed: decision._tag !== "Deny",
            decision,
          }),
        )
        yield* syncPending(one)
        // A live call resumes with it; a parked card just goes: nothing wakes the session.
        if (answer !== null) yield* Deferred.succeed(answer, decision)
        return done.value
      }) as SessionRequests["Service"]["settle"],
    })

    /** Claude's call of `sleep_until` in `one`: armed, or why not. */
    const sleepIn = (one: Held, call: SleepCall): Effect.Effect<SleepOutcome> =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const from = call.since === "now" ? cursorBefore(now + 1) : cursorBefore(one.turnFrom)
        const happened = call.until === null ? null : yield* journal.happened(call.until, from)
        const refusal = sleepRefusalOf({
          background: one.session.background ?? 0,
          wakesInARow: one.session.wakesInARow ?? 0,
          happened,
        })
        if (refusal !== null) return refusal
        const sleep = armedSleepOf({
          id: sleepIdOf(crypto.randomUUID()),
          until: call.until,
          about: call.about,
          deadline: now + call.minutes * 60_000,
          from,
        })
        one.sleepNote = keptNoteOf(call.note)
        yield* update(one, { sleep })
        return { _tag: "Armed", sleep } as const
      })

    /** The sleep `sleepId` of `one` is due by `wake`, or overslept; the pass of the wakes looks again. */
    const wakeSleep = (one: Held, sleepId: string, cause: Wake) =>
      Effect.gen(function* () {
        const next = wokenSleep(one.session.sleep ?? null, sleepId, cause)
        if (next === null) return
        yield* update(one, { sleep: next, updatedAt: yield* Clock.currentTimeMillis })
        if (next.state === "overslept") yield* notify(one, "overslept", "attention")
        if (next.state === "due") yield* wake
      })

    /** "Wake now": `one` wakes up at once, on my place, in its own mode. */
    const wakeNowOf = (one: Held) =>
      carriedOn(
        Effect.gen(function* () {
          const text = yield* turns.withPermits(1)(
            Effect.gen(function* () {
              if (one.turn || !isSleeping(one.session.sleep)) {
                return yield* refused(SessionsMessages.text("notAsleep"))
              }
              return yield* beginWake(one, true)
            }),
          )
          if (text === null) return null
          // Those that still wait are told how many work now.
          yield* wake
          return openAndSend(one, text)
        }),
      )

    const inbox = SessionInbox.of({
      post: Effect.fn("sessions.SessionInbox.post")(function* (id: string, letter: Letter) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = held.get(id)
        if (one === undefined) return
        one.letters.set(senderOf(letter.key), { letter, at: yield* Clock.currentTimeMillis })
        yield* showLetters(one)
        if (letter.alone) yield* wake
      }),
      withdraw: Effect.fn("sessions.SessionInbox.withdraw")(function* (
        id: string,
        sender?: string,
      ) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        const one = held.get(id)
        if (one === undefined) return
        if (sender === undefined) one.letters.clear()
        else one.letters.delete(sender)
        yield* showLetters(one)
      }),
      sent: Stream.fromPubSub(sentLetters),
    })

    const pauses = PausedTurns.of({
      retry: Effect.fn("sessions.PausedTurns.retry")(function* (id) {
        yield* Effect.annotateCurrentSpan(SPAN_ATTRIBUTES.session, id)
        yield* retryPaused(yield* find(id))
      }),
    })

    return Context.make(HeldSessions, sessions).pipe(
      Context.add(PausedTurns, pauses),
      Context.add(SessionRequests, requests),
      Context.add(SessionInbox, inbox),
    )
  }),
)

/**
 * `CreateSession { workspace, title? }`: a session I open in the workspace's own folder, no
 * worktree (`ME_GRANT`). A workspace whose folder is gone is refused like a missing folder.
 */
export const createInWorkspace = (workspace: string, title: string | undefined) =>
  Effect.gen(function* () {
    const found = yield* (yield* Workspaces).get(workspace)
    if (!found.available) {
      return yield* new Refused({
        message: SessionsMessages.text("folderMissing", { cwd: found.path }),
      })
    }
    return yield* (yield* HeldSessions).create(
      new SessionSpec({
        cwd: found.path,
        workspace: found.id,
        ...(title === undefined ? {} : { title }),
        grant: ME_GRANT,
        // One I open is offered my actions as subagents, those bound to its workspace.
        subagents: true,
      }),
    )
  })
