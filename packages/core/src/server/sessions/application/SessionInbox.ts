import { Context, type Effect, type Stream } from "effect"

/**
 * One letter for a session: what Daive owes Claude there (`letters.ts` of the SDK). One per
 * session and per sender: posting again with the same sender replaces it, `alone` included.
 */
export interface Letter {
  /** `"<sender>:…"`: `"runs:run-1,run-2"`, `"events:<session>"`; the sender comes before the first ":". */
  readonly key: string
  /** The envelope, and the sentence for Claude that follows it. */
  readonly text: string
  /** It carries text written by others: the session is marked `readOutside` before it leaves. */
  readonly outside: boolean
  /** It may start a turn of its own; otherwise it waits for my next message. */
  readonly alone: boolean
}

/** The sender of the letter `key`: what comes before its first ":". */
export const senderOf = (key: string): string => {
  const at = key.indexOf(":")
  return at < 0 ? key : key.slice(0, at)
}

/**
 * The letters of the sessions, delivered by `SessionsService`: those of a session leave together,
 * in one message. One `alone` leaves in a turn of its own once the session is ready (started, no
 * turn under way, nothing queued, not stopped by me, neither failed nor interrupted, no request
 * asked live, nothing in its background, not asleep), through the gate of the turns, after my
 * messages; the pause of the automations holds it, and its turn counts in `wakesInARow`.
 * Otherwise they leave glued before my next message. In memory: what posts them posts them again
 * after a restart. A session closed drops its letters.
 */
export class SessionInbox extends Context.Service<
  SessionInbox,
  {
    /** Posts `letter` to `session`, in place of the one of the same sender; a session not held: nothing. */
    readonly post: (session: string, letter: Letter) => Effect.Effect<void>
    /** Drops the letters of `session` that have not left: every one, or those of `sender`. */
    readonly withdraw: (session: string, sender?: string) => Effect.Effect<void>
    /**
     * Each letter as it left, in a turn of its own or before my message: one item per letter,
     * even when several left in one message.
     */
    readonly sent: Stream.Stream<{ readonly session: string; readonly key: string }>
  }
>()("@daive/core/server/sessions/SessionInbox") {}
