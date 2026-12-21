import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/** The longest path a note names. */
export const PATH_LIMIT = 1024

/** How long a quoted line is kept: a comparison cuts the file's line the same way. */
export const QUOTED_LINE_LIMIT = 400

/** How many lines a note quotes at most, and how many of context it keeps on each side. */
export const QUOTE_LINES_LIMIT = 40
export const CONTEXT_LINES = 3

/** A path from the top of the checkout, as git writes it. */
export const ReviewPath = Schema.String.check(Schema.isMaxLength(PATH_LIMIT))

/** One line as I saw it, cut to 400 characters (a comparison cuts the file's line the same way). */
export const QuotedLine = Schema.String.check(Schema.isMaxLength(QUOTED_LINE_LIMIT))

/** Lines of a file in a diff, 1-based, inclusive: `new` (the file now) or `old` (removed lines). */
export class LinesAnchor extends Schema.TaggedClass<LinesAnchor>()("Lines", {
  path: ReviewPath,
  side: Schema.Literals(["new", "old"]),
  start: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  end: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  /** One per line: `end - start + 1` of them, or the server refuses. */
  quote: Schema.Array(QuotedLine).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(QUOTE_LINES_LIMIT),
  ),
  before: Schema.Array(QuotedLine).check(Schema.isMaxLength(CONTEXT_LINES)),
  after: Schema.Array(QuotedLine).check(Schema.isMaxLength(CONTEXT_LINES)),
}) {}

/** A whole file: "drop it", "split it". The only anchor of a binary or a cut file. */
export class FileAnchor extends Schema.TaggedClass<FileAnchor>()("File", { path: ReviewPath }) {}

/** A block of a plan (paragraph, list item, code fence), by its text. */
export class BlockAnchor extends Schema.TaggedClass<BlockAnchor>()("Block", {
  request: Schema.String,
  quote: Schema.String.check(Schema.isMaxLength(4000)),
  before: Schema.NullOr(QuotedLine),
  after: Schema.NullOr(QuotedLine),
}) {}

export const Anchor = Schema.Union([LinesAnchor, FileAnchor, BlockAnchor])
export type Anchor = typeof Anchor.Type

export const NoteId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{8,40}$/))

/** The longest note I write, and the longest change I suggest. */
export const NOTE_BODY_LIMIT = 4000
export const SUGGESTION_LIMIT = 8000

/** A note I write on the code, a file or a plan, before and after I send it. */
export class Annotation extends Schema.Class<Annotation>("Annotation")({
  /** Drawn by the web (`crypto.randomUUID`). */
  id: NoteId,
  anchor: Anchor,
  body: Schema.String.check(Schema.isMaxLength(NOTE_BODY_LIMIT)),
  /** `new` lines only: what replaces the quoted lines; "" deletes them; null: a comment. */
  suggestion: Schema.NullOr(Schema.String.check(Schema.isMaxLength(SUGGESTION_LIMIT))),
  /** A note reopened from an earlier round: "again, round 1 #2". */
  follows: Schema.optionalKey(Schema.Struct({ round: Schema.Int, n: Schema.Int })),
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
}) {}

/** Where a note's lines are now. Computed by `follow.ts`, pure. */
export const NotePlacement = Schema.Union([
  /** Still there, at the same place or not; `near`: the lines around them changed. */
  Schema.TaggedStruct("Here", { start: Schema.Int, end: Schema.Int, near: Schema.Boolean }),
  Schema.TaggedStruct("Changed", {
    start: Schema.Int,
    end: Schema.Int,
    now: Schema.Array(QuotedLine),
  }),
  Schema.TaggedStruct("Gone", {}),
  /** `old` side: the removed lines are in the file again. */
  Schema.TaggedStruct("Back", { start: Schema.Int, end: Schema.Int }),
  /** Over 1 MiB, unreadable, outside. */
  Schema.TaggedStruct("Unread", { reason: Text }),
])
export type NotePlacement = typeof NotePlacement.Type

/** The path an anchor of the code names; `null` for a block of a plan. */
export const pathOfAnchor = (anchor: Anchor): string | null =>
  anchor._tag === "Block" ? null : anchor.path
