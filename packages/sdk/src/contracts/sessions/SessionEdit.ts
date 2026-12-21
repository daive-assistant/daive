import { Schema } from "effect"

/**
 * The code Claude wrote in a session, one edit at a time: what a plugin whose manifest declares
 * `"reads": ["sessionEdits"]` reads (`SessionEdits` of `@daive/sdk/server`). One of the two narrow
 * exceptions to « a plugin never reads what was said »: the code, and at most
 * `SESSION_EDIT_LIMITS.why` characters of the words that led to it. Never the rest of the
 * conversation.
 */

/** The bounds of an edit: a longer `after` is not listed; `why` is cut. */
export const SESSION_EDIT_LIMITS = { after: 20_000, why: 400 } as const

/** The tools whose calls are edits. */
export const SessionEditTool = Schema.Literals(["Edit", "MultiEdit", "Write"])
export type SessionEditTool = typeof SessionEditTool.Type

/**
 * Why Claude wrote it: what Claude said last before the edit in its turn (`claude`), else my
 * message that opened the turn (`me`). Cut to `SESSION_EDIT_LIMITS.why` characters, passed through
 * the core's `Redactor`. Text, never Markdown.
 */
export const SessionEditWhy = Schema.Struct({
  text: Schema.String.check(Schema.isMaxLength(SESSION_EDIT_LIMITS.why)),
  said: Schema.Literals(["claude", "me"]),
})
export type SessionEditWhy = typeof SessionEditWhy.Type

/** One edit Claude made without error: one `Edit`, one part of a `MultiEdit`, or one `Write`. */
export const SessionEdit = Schema.Struct({
  /** The session's id. */
  session: Schema.String,
  /** The id of the call (`ToolUse`). */
  toolUse: Schema.String,
  /** Its place in a `MultiEdit`, from 0; `0` for an `Edit` or a `Write`. */
  part: Schema.Int,
  /** The `seq` of the call in the conversation: what the session's page takes (`?at=<seq>`). */
  seq: Schema.Int,
  /** The turn it is in, as the session's page counts them (`countTurn`), from 1. */
  turn: Schema.Int,
  /** When Claude made the call, epoch milliseconds. */
  at: Schema.Number,
  /** The file, absolute: a path Claude gave relative to the session's folder is resolved there. */
  file: Schema.String,
  tool: SessionEditTool,
  /** What it replaced (`old_string`); `null` for a `Write`. */
  before: Schema.NullOr(Schema.String),
  /** What it wrote (`new_string`, or the whole content of a `Write`). */
  after: Schema.String.check(Schema.isMaxLength(SESSION_EDIT_LIMITS.after)),
  /** Every occurrence of `before` was replaced (`replace_all`). */
  everywhere: Schema.Boolean,
  /** A `Write` whose result says it created the file; `false` when unknown, and for an edit. */
  created: Schema.Boolean,
  why: SessionEditWhy,
})
export type SessionEdit = typeof SessionEdit.Type
