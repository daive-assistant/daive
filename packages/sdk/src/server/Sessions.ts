import { Context, Effect, Option, Stream } from "effect"
import {
  type DeclaredResult,
  literal,
  Refused,
  type SessionDraft,
  type SessionEntry,
  type SessionOptions,
  type SessionSpec,
  type SessionSummary,
  type Text,
} from "../contracts/index.ts"

/**
 * What a plugin opens a session with: the core sets the rest itself. `run` and `action` are a run's
 * (`RunScope.openSession`), `silent` a child run's, `workspace` and `worktree` the placement's.
 */
export type PluginSessionSpec = Omit<
  SessionSpec,
  "run" | "action" | "silent" | "grant" | "workspace" | "worktree" | "listens" | "subagents"
>

/** How a plugin sends a message: with a label, its own, drawn as a line (`Round 7`). */
export interface SendOptions {
  readonly label?: Text
}

/**
 * A session this plugin holds: opened by it, or by a run of an action kind it declares. Each call
 * checks again that the session is still held. Never `answer`: only I answer a request, from the
 * web.
 */
export interface OwnSession {
  readonly id: string
  /** The session as a row shows it now. */
  readonly summary: Effect.Effect<SessionSummary, Refused>
  /**
   * Sends `text`, which starts a turn or waits for the one under way. Outside the body of a run, it
   * also waits for a place while as many sessions work as I allow, behind my own messages: it
   * answers once queued. From a run's body it never waits for a place.
   *
   * With a `label`, the message is the plugin's own: it leaves in its envelope
   * (`pluginMessageOf`), the conversation draws it as a line of its own (`Round 7`), never as a
   * message of mine, and reads it again after a restart. `parsePluginMessage` tells it in `watch`.
   */
  readonly send: (text: string, options?: SendOptions) => Effect.Effect<void, Refused>
  /** Its conversation: what it holds so far, then each event as it comes. */
  readonly watch: Stream.Stream<SessionEntry, Refused>
  /** The block Claude is writing, whole, at most 10 a second; `null` between blocks. */
  readonly drafts: Stream.Stream<SessionDraft | null, Refused>
  /** Ends the turn under way; the session stays. */
  readonly interrupt: Effect.Effect<void, Refused>
  /** Model and effort from its next turn on; never its permission mode. */
  readonly setOptions: (
    options: Omit<SessionOptions, "permissionMode">,
  ) => Effect.Effect<void, Refused>
  /** What it declared last (its structured output), if it declared anything. */
  readonly result: Effect.Effect<Option.Option<DeclaredResult>, Refused>
  /**
   * Moves it to the folder `cwd`, where the document it is about moved (a draft saved under its
   * name): what Claude Code keeps of it follows. Refused while it works.
   */
  readonly relocate: (cwd: string, origin?: SessionRelocation) => Effect.Effect<void, Refused>
  /** "keep": stops holding it, at once. "remove": its worktree goes too, refused while it works. */
  readonly close: (worktree: "keep" | "remove") => Effect.Effect<void, Refused>
}

/**
 * The sessions of Claude Code this Daive holds, as a plugin sees them: every one as a row shows it,
 * and its own whole. Another's is as unknown to it as no session.
 */
export class Sessions extends Context.Service<
  Sessions,
  {
    /** Every session, as a row shows it. Never what was said. */
    readonly list: Effect.Effect<ReadonlyArray<SessionSummary>>
    /** The same, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<SessionSummary>>
    /**
     * Holds a new session of its own; it starts with its first message. Opened from a run's body,
     * it gets the run's bounds, as `RunScope.openSession` gives them.
     */
    readonly create: (spec: PluginSessionSpec) => Effect.Effect<OwnSession, Refused>
    /** A session this plugin holds; another's is as unknown as no session. */
    readonly own: (id: string) => Effect.Effect<OwnSession, Refused>
  }
>()("@daive/sdk/server/Sessions") {}

/** What a session's origin becomes as it moves (`OwnSession.relocate`), and its name, if it changes. */
export interface SessionRelocation {
  readonly label?: string
  readonly href?: string
  /** Its name from now on: the saved thing's own (a draft first named "Untitled draft"). */
  readonly title?: string
}

/**
 * An `OwnSession` for a test's fake of `Sessions`: what `partial` gives, the rest refused (a
 * stream fails at once), so that a test writes only what its subject calls.
 */
export const fakeOwnSession = (
  partial: Partial<OwnSession> & { readonly id: string },
): OwnSession => {
  const refused = new Refused({ message: literal(`Not faked: session ${partial.id}`) })
  return {
    summary: Effect.fail(refused),
    send: () => Effect.fail(refused),
    watch: Stream.fail(refused),
    drafts: Stream.fail(refused),
    interrupt: Effect.fail(refused),
    setOptions: () => Effect.fail(refused),
    result: Effect.succeed(Option.none()),
    relocate: () => Effect.fail(refused),
    close: () => Effect.fail(refused),
    ...partial,
  }
}
