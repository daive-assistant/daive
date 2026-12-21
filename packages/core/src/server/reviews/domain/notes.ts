import {
  type Anchor,
  type Annotation,
  CONTEXT_LINES,
  FileAnchor,
  followLines,
  LinesAnchor,
  type NotePlacement,
  QUOTE_LINES_LIMIT,
  quotedLineOf,
  ReviewsMessages,
  type Text,
} from "@daive/sdk/contracts"

/** What a note's file holds now, as `placeOf` reads it. */
export type FileRead =
  | { readonly _tag: "Lines"; readonly lines: ReadonlyArray<string> }
  /** No such file (deleted, or never there). */
  | { readonly _tag: "Missing" }
  /** Over 1 MiB, unreadable, outside the checkout, or beyond the files one read looks at. */
  | { readonly _tag: "Unread"; readonly reason: Text }

/**
 * Whether `path` may name a file of the checkout before anything reads it: relative, plain, no
 * `..` nor `.` segment, no NUL. Its real path is checked when it is read. Pure.
 */
export const isPlainRelative = (path: string): boolean =>
  path !== "" &&
  !path.startsWith("/") &&
  !path.startsWith("\\") &&
  !/^[A-Za-z]:/.test(path) &&
  !path.includes("\0") &&
  path.split(/[/\\]/).every((part) => part !== "" && part !== "." && part !== "..")

/** Why a note cannot be kept in the review of the changes, `null` when it can. Pure. */
export const refusalOfNote = (note: Annotation): Text | null => {
  const { anchor } = note
  if (anchor._tag === "Block") return ReviewsMessages.text("planNote")
  if (!isPlainRelative(anchor.path)) return ReviewsMessages.text("outsideFolder")
  if (anchor._tag === "Lines" && anchor.quote.length !== anchor.end - anchor.start + 1) {
    return ReviewsMessages.text("linesMismatch")
  }
  if (note.suggestion !== null && (anchor._tag !== "Lines" || anchor.side !== "new")) {
    return ReviewsMessages.text("suggestionNewOnly")
  }
  return null
}

/**
 * Where the lines of `anchor` are in its file now. A whole file is `Here` while it exists; lines
 * of a file gone are `Gone`, and removed lines of it stay `Here` (still removed). Pure.
 */
export const placeOf = (anchor: Anchor, read: FileRead): NotePlacement => {
  if (anchor._tag === "Block") return { _tag: "Unread", reason: ReviewsMessages.text("planNote") }
  if (read._tag === "Unread") return { _tag: "Unread", reason: read.reason }
  if (anchor._tag === "File") {
    return read._tag === "Missing"
      ? { _tag: "Gone" }
      : { _tag: "Here", start: 1, end: Math.max(1, read.lines.length), near: false }
  }
  if (read._tag === "Missing") {
    return anchor.side === "old"
      ? { _tag: "Here", start: anchor.start, end: anchor.end, near: false }
      : { _tag: "Gone" }
  }
  return followLines(anchor, read.lines)
}

/** The lines `start` to `end` of `lines` as a note quotes them, with their context. Pure. */
export const anchorAt = (
  path: string,
  lines: ReadonlyArray<string>,
  start: number,
  end: number,
): LinesAnchor =>
  new LinesAnchor({
    path,
    side: "new",
    start,
    end,
    quote: lines.slice(start - 1, end).map(quotedLineOf),
    before: lines.slice(Math.max(0, start - 1 - CONTEXT_LINES), start - 1).map(quotedLineOf),
    after: lines.slice(end, end + CONTEXT_LINES).map(quotedLineOf),
  })

/**
 * A note's anchor on the text Claude found when it got the note, from where its lines were then:
 * what its verdict starts from. `null`: already gone. Lines that could not be read, and removed
 * lines, keep the anchor I wrote. Pure.
 */
export const fromOf = (
  anchor: Anchor,
  place: NotePlacement,
  read: FileRead,
): LinesAnchor | FileAnchor | null => {
  if (anchor._tag === "Block") return null
  if (place._tag === "Gone") return null
  if (anchor._tag === "File") return new FileAnchor({ path: anchor.path })
  if (anchor.side === "old" || read._tag !== "Lines") return anchor
  if (place._tag === "Here" || place._tag === "Changed") {
    const end = Math.min(place.end, place.start + QUOTE_LINES_LIMIT - 1, read.lines.length)
    return end < place.start ? null : anchorAt(anchor.path, read.lines, place.start, end)
  }
  return anchor
}
