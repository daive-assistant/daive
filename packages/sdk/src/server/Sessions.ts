import { Context, type Effect, type Option, type Stream } from "effect"
import type {
  DeclaredResult,
  PastSession,
  PermissionDecision,
  Refused,
  Session,
  SessionDraft,
  SessionEntry,
  SessionOptions,
  SessionSlashCommand,
  SessionSpec,
} from "../contracts/index.ts"

/** The sessions of Claude Code this Daive holds: the one way a plugin talks to Claude. */
export class Sessions extends Context.Service<
  Sessions,
  {
    /** The sessions held, now. */
    readonly list: Effect.Effect<ReadonlyArray<Session>>
    /** The sessions held, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Session>>
    /** The session `id`, if it is held. */
    readonly get: (id: string) => Effect.Effect<Session, Refused>
    /**
     * Holds a new session; it starts with its first message. Opened by a plugin from a run's body,
     * it gets the run's bounds as `RunScope.openSession` gives them: my default mode at most when
     * nobody is behind the run, unattended, marked.
     */
    readonly create: (spec: SessionSpec) => Effect.Effect<Session, Refused>
    /** Sends `text` to the session `id`, which starts a turn or waits for the one under way. */
    readonly send: (id: string, text: string) => Effect.Effect<void, Refused>
    /** The conversation of the session `id`: what it holds so far, then each event as it comes. */
    readonly watch: (id: string) => Stream.Stream<SessionEntry, Refused>
    /** Every event of every session, from now on. */
    readonly events: Stream.Stream<{ readonly sessionId: string; readonly entry: SessionEntry }>
    readonly answer: (
      id: string,
      requestId: string,
      decision: PermissionDecision,
    ) => Effect.Effect<void, Refused>
    /** Ends the turn under way; the session stays. */
    readonly interrupt: (id: string) => Effect.Effect<void, Refused>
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
    /** Writes again a message still queued in the session `id`; it goes to the end of the queue. */
    readonly editQueued: (id: string, message: string, text: string) => Effect.Effect<void, Refused>
    /** Takes a message out of the queue of the session `id`: it is never sent. */
    readonly removeQueued: (id: string, message: string) => Effect.Effect<void, Refused>
    /**
     * Stops holding the session `id`, ending what it does; a worktree Daive owns for it is kept or
     * removed (removal refused, with why, when something would be lost).
     */
    readonly close: (id: string, worktree: "keep" | "remove") => Effect.Effect<void, Refused>
    /** What the session `id` declared last (its structured output), if it declared anything. */
    readonly result: (id: string) => Effect.Effect<Option.Option<DeclaredResult>, Refused>
    /**
     * Moves the session `id` to the folder `cwd`, where the document it is about moved (a draft
     * saved under its name): what Claude Code keeps of it follows, so that its next message
     * resumes the same conversation there. `origin` changes its origin's label and link. Refused
     * while it works; a plugin moves only its own sessions.
     */
    readonly relocate: (
      id: string,
      cwd: string,
      origin?: SessionRelocation,
    ) => Effect.Effect<Session, Refused>
  }
>()("@daive/sdk/server/Sessions") {}

/** What a session's origin becomes as it moves (`Sessions.relocate`), and its name, if it changes. */
export interface SessionRelocation {
  readonly label?: string
  readonly href?: string
  /** Its name from now on: the saved thing's own (a draft first named "Untitled draft"). */
  readonly title?: string
}
