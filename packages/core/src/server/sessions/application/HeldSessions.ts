import type {
  DeclaredResult,
  EventCursor,
  EventMatch,
  MoveTo,
  PastSession,
  PermissionDecision,
  Refused,
  SendWhenRequest,
  Session,
  SessionDraft,
  SessionEntry,
  SessionOptions,
  SessionSlashCommand,
  SessionSleep,
  SessionSpec,
  Text,
  Wake,
} from "@daive/sdk/contracts"
import type { SessionRelocation } from "@daive/sdk/server"
import { Context, type Effect, type Option, type Stream } from "effect"
import type { SleepRefusal } from "../domain/sleep.ts"

/** Who sends a message, and whether it may wait for a place (`Preferences.sessions.atOnce`). */
export interface SendOptions {
  /** A plugin's message waits behind mine, and leaves one place free. Absent: me. */
  readonly by?: "me" | "plugin" | undefined
  /** It never waits for a place: the body of a live run sends it. */
  readonly now?: boolean | undefined
  /**
   * A plugin's label (`OwnSession.send(text, { label })`, set by its facade alone): the message
   * leaves in its envelope (`pluginMessageOf`), the one way a message is drawn as a plugin's line.
   */
  readonly label?: Text | undefined
}

/** Claude's call of `sleep_until`, checked by the tool (`app/SessionSleepTool.ts`). */
export interface SleepCall {
  /** The deadline, in minutes from now (1 to 10,080). */
  readonly minutes: number
  /** The event it waits for; `null`: the deadline alone. */
  readonly until: EventMatch | null
  /** What the event is about, as its plugin says it (`team/api!42`). */
  readonly about: string | null
  /** The events from the start of the turn, or from now. */
  readonly since: "turn" | "now"
  /** What to do on waking, for Claude itself. */
  readonly note: string
}

/** What came of a call of `sleep_until`: armed, or why not. */
export type SleepOutcome = { readonly _tag: "Armed"; readonly sleep: SessionSleep } | SleepRefusal

/**
 * The sessions of Claude Code this Daive holds, whole: the core's own service, which its RPCs, its
 * runs (through `LinkedSessions`) and the sandbox use. A plugin never gets it: it gets the SDK's
 * `Sessions`, narrower, built for it by `pluginSessionsOf`. `heldSessionsAtom` of the web is the
 * same sessions, as the interface lists them.
 */
export class HeldSessions extends Context.Service<
  HeldSessions,
  {
    /** The sessions held, now. */
    readonly list: Effect.Effect<ReadonlyArray<Session>>
    /** The sessions held, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Session>>
    /** The session `id`, if it is held. */
    readonly get: (id: string) => Effect.Effect<Session, Refused>
    /**
     * The session `id` and what it was opened with, if it is held; `shadowed`, the keys of its
     * subagents its process runs another definition under (none while no process is open).
     */
    readonly opened: (id: string) => Effect.Effect<
      {
        readonly session: Session
        readonly spec: SessionSpec
        readonly shadowed: ReadonlySet<string>
      },
      Refused
    >
    /** Holds a new session; it starts with its first message. */
    readonly create: (spec: SessionSpec) => Effect.Effect<Session, Refused>
    /**
     * The session `id` handed over to another run, which `spec` names (`run`, `origin`, `grant`,
     * what it may do): the same conversation, folder, model and effort; its next message goes on
     * with it. One no longer held is held again from what Claude Code keeps of it, `costUsd` being
     * what it had cost. Refused while it works, sleeps, waits for me or has messages waiting, and
     * when Claude Code keeps nothing of it any more.
     */
    readonly take: (
      id: string,
      spec: SessionSpec,
      costUsd: number,
    ) => Effect.Effect<Session, Refused>
    /**
     * Sends `text` to the session `id`, which starts a turn, or waits for the one under way, or for
     * a place when as many processes work as `Preferences.sessions.atOnce` (unless `now`).
     */
    readonly send: (id: string, text: string, options?: SendOptions) => Effect.Effect<void, Refused>
    /**
     * Sends `text` I typed to the session `id` (`SendToSession`), as `send` does: its message is
     * `mine`, and each `@agent-<key>` it names of a subagent the session is offered starts once
     * without a card in the turn it opens. No other sender's text gives such a pass.
     */
    readonly sendMine: (id: string, text: string) => Effect.Effect<void, Refused>
    /**
     * "Send when…": my `text` is queued in the session `id`, whatever it does, and leaves once
     * what `when` says happens (`release`). A deadline past or more than 7 days ahead is refused.
     */
    readonly sendWhen: (
      id: string,
      text: string,
      when: SendWhenRequest,
    ) => Effect.Effect<void, Refused>
    /**
     * What `wake` (its event, its deadline) does to the message `message` the session `id` keeps
     * for later: it leaves as a message of mine, or it expires, waits for me and tells me. Written
     * in memory, then it leaves: a short write, called again without effect. Gone: nothing.
     */
    readonly release: (id: string, message: string, wake: Wake) => Effect.Effect<void>
    /**
     * The messages of the session `id` that wait for a place, or for my word (`Session.queueKept`,
     * lifted): `start` sends the first one now, past the places (Start now); otherwise they go in
     * their turn (Send all). Refused when nothing is queued.
     */
    readonly releaseQueue: (id: string, start: boolean) => Effect.Effect<void, Refused>
    /** The conversation of the session `id`: what it holds so far, then each event as it comes. */
    readonly watch: (id: string) => Stream.Stream<SessionEntry, Refused>
    /**
     * The conversation of the session `id` as `watch` starts with it: what it holds now. One that is
     * no longer held still answers for 5 minutes: a run closes its sessions as soon as it ends.
     */
    readonly entries: (id: string) => Effect.Effect<ReadonlyArray<SessionEntry>, Refused>
    /** Every event of every session, from now on. */
    readonly events: Stream.Stream<{ readonly sessionId: string; readonly entry: SessionEntry }>
    /**
     * The entries each held session keeps in memory now, never read from disk: none for one whose
     * conversation was not read since the server started.
     */
    readonly inMemory: Effect.Effect<
      ReadonlyArray<{ readonly sessionId: string; readonly entries: ReadonlyArray<SessionEntry> }>
    >
    /** My answer to a request of the session `id`: the web's alone. */
    readonly answer: (
      id: string,
      requestId: string,
      decision: PermissionDecision,
    ) => Effect.Effect<void, Refused>
    /** Ends the turn under way; the session stays. */
    readonly interrupt: (id: string) => Effect.Effect<void, Refused>
    /**
     * Ends the turn under way of the session `id`, then closes its process if tasks still live
     * in it: they end with it, stopped by me. The session stays; the next message opens it again.
     * What a run's Stop and Pause do to its sessions.
     */
    readonly halt: (id: string) => Effect.Effect<void, Refused>
    /** Stops holding the session `id`. */
    readonly remove: (id: string) => Effect.Effect<void, Refused>
    /** The most recent sessions Claude Code keeps on this machine. */
    readonly past: (limit: number) => Effect.Effect<ReadonlyArray<PastSession>, Refused>
    /** Holds a past session again, with its conversation. */
    readonly resume: (id: string) => Effect.Effect<Session, Refused>
    /** The block Claude is writing in the session `id`, whole, at most 10 a second; `null` between blocks. */
    readonly drafts: (id: string) => Stream.Stream<SessionDraft | null, Refused>
    /**
     * The slash commands Claude Code reported for the session `id` (its skills, its own commands,
     * MCP prompts), at once and on every change; `null` while no process of it told.
     */
    readonly slashCommands: (
      id: string,
    ) => Stream.Stream<ReadonlyArray<SessionSlashCommand> | null, Refused>
    /** Model, effort and mode of the session `id`, from its next turn on. */
    readonly setOptions: (id: string, options: SessionOptions) => Effect.Effect<Session, Refused>
    /** Writes again a message still queued in the session `id`; it keeps its place. */
    readonly editQueued: (id: string, message: string, text: string) => Effect.Effect<void, Refused>
    /** Takes a message out of the queue of the session `id`: it is never sent. */
    readonly removeQueued: (id: string, message: string) => Effect.Effect<void, Refused>
    /** Moves a message of the queue of the session `id`; refused when the queue changed. */
    readonly moveQueued: (id: string, message: string, to: MoveTo) => Effect.Effect<void, Refused>
    /**
     * Sends a message of the queue of the session `id` now: the turn under way stops, the others
     * stay queued, and it starts the next turn, past the places.
     */
    readonly sendQueuedNow: (id: string, message: string) => Effect.Effect<void, Refused>
    /**
     * Stops holding the session `id`, ending what it does; a worktree Daive owns for it is kept or
     * removed (removal refused, with why, when something would be lost).
     */
    readonly close: (id: string, worktree: "keep" | "remove") => Effect.Effect<void, Refused>
    /** What the session `id` declared last (its structured output), if it declared anything. */
    readonly result: (id: string) => Effect.Effect<Option.Option<DeclaredResult>, Refused>
    /**
     * Claude's call of `sleep_until` in the session `id`: arms its sleep, which falls asleep when
     * the turn ends (its process then closes), or says why not (`SleepRefusal`). A second call in
     * the same turn replaces the first.
     */
    readonly sleep: (id: string, call: SleepCall) => Effect.Effect<SleepOutcome, Refused>
    /**
     * The sleep `sleepId` of the session `id` is due, by `wake` (its event, its deadline): written,
     * and it starts once a place is free beside mine and the automations are not paused. A deadline
     * more than a day late leaves it overslept, and tells me. Two causes at once: the first wins;
     * another sleep, or none: nothing.
     */
    readonly wake: (id: string, sleepId: string, wake: Wake) => Effect.Effect<void>
    /**
     * "Wake now": the sleeping session `id` wakes up at once, in its own mode, on my place. Refused
     * `core.sessions.notAsleep` when it does not sleep.
     */
    readonly wakeNow: (id: string) => Effect.Effect<void, Refused>
    /** The session `id` no longer waits ("×", "Discard"); Claude is not told. */
    readonly cancelSleep: (id: string) => Effect.Effect<void, Refused>
    /**
     * The letter of the events the session `id` listens to left, up to `cursor`
     * (`Session.listenedTo`): what came after it is told next. An older cursor changes nothing.
     */
    readonly listened: (id: string, cursor: EventCursor) => Effect.Effect<void>
    /** Whether the event the sleep `sleepId` waits for is no longer declared: its deadline alone wakes it. */
    readonly loseSleep: (id: string, sleepId: string, lost: boolean) => Effect.Effect<void>
    /**
     * Moves the session `id` to the folder `cwd`, where the document it is about moved (a draft
     * saved under its name): what Claude Code keeps of it follows, so that its next message
     * resumes the same conversation there. `origin` changes its origin's label and link. Refused
     * while it works.
     */
    readonly relocate: (
      id: string,
      cwd: string,
      origin?: SessionRelocation,
    ) => Effect.Effect<Session, Refused>
  }
>()("@daive/core/server/sessions/HeldSessions") {}
