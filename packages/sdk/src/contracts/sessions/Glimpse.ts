import { Schema } from "effect"

/** How many characters a line of a glimpse keeps at most. */
export const GLIMPSE_LINE_LIMIT = 200
/** How many characters the target of a tool call keeps at most. */
export const GLIMPSE_TARGET_LIMIT = 80
/** How many lines a glimpse keeps at most: the last ones. */
export const GLIMPSE_LINES = 8

/**
 * One thing a session did, on one line of plain text (never Markdown, never a link): Claude said
 * something (`Said`), called a tool on a target (`Called`; the target is empty when its input names
 * none), or asked me something (`Asked`). A line keeps `GLIMPSE_LINE_LIMIT` characters at most, a
 * target `GLIMPSE_TARGET_LIMIT`; every text is scrubbed of the known secrets.
 */
export const GlimpseLine = Schema.TaggedUnion({
  Said: { text: Schema.String },
  Called: { tool: Schema.String, target: Schema.String },
  Asked: { text: Schema.String },
})
export type GlimpseLine = typeof GlimpseLine.Type

/** A line of a glimpse at its place in the conversation: `seq` and `at` of its entry. */
export const GlimpseRow = Schema.Struct({ seq: Schema.Int, at: Schema.Number, line: GlimpseLine })
export type GlimpseRow = typeof GlimpseRow.Type

/**
 * The last things a session did (`WatchGlimpses`), kept in memory only: after a restart a session
 * has none until it does something again, and the web shows `Session.lastWords` meanwhile.
 */
export class SessionGlimpse extends Schema.Class<SessionGlimpse>("SessionGlimpse")({
  /** The session. */
  id: Schema.String,
  /** The last things it did, the oldest first; 8 at most; empty once the session is removed. */
  lines: Schema.Array(GlimpseRow),
}) {}
