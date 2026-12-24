import { Schema } from "effect"

/**
 * What was said in a session, one message at a time: what a plugin whose manifest declares
 * `"reads": ["conversations"]` reads (`SessionTexts` of `@daive/sdk/server`). The words alone:
 * never what a tool was called with nor what it answered, never what Claude thought, never a
 * command I ran myself (`!`) nor what it printed.
 */

/** The bounds of a turn: a longer `text` is cut. */
export const SESSION_TURN_LIMITS = { text: 8_000 } as const

/** One message of a conversation. */
export const SessionTurn = Schema.Struct({
  /**
   * When it was said, epoch milliseconds; for a conversation older than this run of Daive, when
   * it was read again (`SessionEntry.rebuilt`).
   */
  at: Schema.Number,
  /**
   * `claude`, what Claude said; `me`, what Claude was asked: my message, or the one an action or a
   * plugin sent for me. Without what Daive puts around it: the letters before it, the line of a
   * wake-up, the envelope of a plugin's message.
   */
  who: Schema.Literals(["me", "claude"]),
  /** Passed through the core's `Redactor`, then cut to `SESSION_TURN_LIMITS.text` characters. */
  text: Schema.String.check(Schema.isMaxLength(SESSION_TURN_LIMITS.text)),
})
export type SessionTurn = typeof SessionTurn.Type
