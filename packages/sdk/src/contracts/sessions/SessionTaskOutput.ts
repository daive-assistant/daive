import { Schema } from "effect"

/**
 * What a command of a session printed (`ReadSessionTaskOutput`): the end of it, as a terminal would
 * leave it (no colors, a redrawn line in its last state) and scrubbed, `SESSION_TASK_LIMITS.outputBytes`
 * at most. Claude Code pushes nothing: whoever shows it reads it again.
 */
export const SessionTaskOutput = Schema.Struct({
  text: Schema.String,
  /** The size of all it printed, in bytes, when Claude Code says it. */
  totalBytes: Schema.NullOr(Schema.Number),
  /** `text` holds only the end of a longer output. */
  truncated: Schema.Boolean,
  /** `false`: Claude Code no longer has it (and `text` is empty), or the task prints nothing to read. */
  available: Schema.Boolean,
})
export type SessionTaskOutput = typeof SessionTaskOutput.Type
