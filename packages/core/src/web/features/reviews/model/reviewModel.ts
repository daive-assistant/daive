import {
  type Annotation,
  CONTEXT_LINES,
  type NotePlacement,
  QUOTE_LINES_LIMIT,
  quotedLineOf,
  type ReviewNote,
  type Session,
} from "@daive/sdk/contracts"

/**
 * What the review of a session's changes computes without React: which files are generated (and
 * folded), what a note quotes of the diff I saw, where a note is drawn, and how many files the
 * draft touches. Pure.
 */

/** A line of a diff, as the page reads it (the SDK's `DiffLine`). */
export interface ReviewDiffLine {
  readonly kind: "context" | "added" | "removed"
  readonly text: string
  readonly oldLine: number | null
  readonly newLine: number | null
}

/** Lines of one side, 1-based, inclusive (the SDK's `DiffRange`). */
export interface ReviewRange {
  readonly side: "old" | "new"
  readonly start: number
  readonly end: number
}

const GENERATED: ReadonlyArray<RegExp> = [
  /(^|\/)pnpm-lock\.yaml$/,
  /\.lock$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)dist\//,
  /\.min\.[^/]+$/,
  /(^|\/)__snapshots__\//,
]

/** Whether `path` is a file a tool writes (a lock, a build, a snapshot): folded at first. */
export const isGenerated = (path: string): boolean => GENERATED.some((rule) => rule.test(path))

/** The lines of one side of a diff, by their number: `new` holds the unchanged and added lines. */
const sideOf = (
  lines: ReadonlyArray<ReviewDiffLine>,
  side: "old" | "new",
): ReadonlyMap<number, string> => {
  const found = new Map<number, string>()
  for (const line of lines) {
    if (side === "new" && line.kind !== "removed" && line.newLine !== null) {
      found.set(line.newLine, line.text)
    }
    if (side === "old" && line.kind !== "added" && line.oldLine !== null) {
      found.set(line.oldLine, line.text)
    }
  }
  return found
}

/** What a note quotes of the diff I saw: its lines, and up to 3 on each side that the diff shows. */
export interface Quoted {
  readonly quote: ReadonlyArray<string>
  readonly before: ReadonlyArray<string>
  readonly after: ReadonlyArray<string>
}

/**
 * The lines of `range` as the diff shows them, cut to 400 characters, with the lines around them
 * that it shows too; `null` when a line of the range is not in the diff, or beyond 40 lines.
 */
export const quotedOf = (
  lines: ReadonlyArray<ReviewDiffLine>,
  range: ReviewRange,
): Quoted | null => {
  if (range.end < range.start || range.end - range.start + 1 > QUOTE_LINES_LIMIT) return null
  const side = sideOf(lines, range.side)
  const quote: Array<string> = []
  for (let line = range.start; line <= range.end; line++) {
    const text = side.get(line)
    if (text === undefined) return null
    quote.push(quotedLineOf(text))
  }
  const before: Array<string> = []
  for (let line = range.start - 1; line >= range.start - CONTEXT_LINES; line--) {
    const text = side.get(line)
    if (text === undefined) break
    before.unshift(quotedLineOf(text))
  }
  const after: Array<string> = []
  for (let line = range.end + 1; line <= range.end + CONTEXT_LINES; line++) {
    const text = side.get(line)
    if (text === undefined) break
    after.push(quotedLineOf(text))
  }
  return { quote, before, after }
}

/**
 * The key of the line a note is drawn under in its file's diff (`new:12`): its last line where it
 * is now, or where I wrote it; `null` for a whole file.
 */
export const belowKeyOf = (note: Annotation, place: NotePlacement | null): string | null => {
  const { anchor } = note
  if (anchor._tag !== "Lines") return null
  if (anchor.side === "new" && (place?._tag === "Here" || place?._tag === "Changed")) {
    return `new:${place.end}`
  }
  return `${anchor.side}:${anchor.end}`
}

/** The path a note is on; `null` for a plan's. */
export const notePathOf = (note: Annotation): string | null =>
  note.anchor._tag === "Block" ? null : note.anchor.path

/** How many distinct files the notes are on. */
export const filesOf = (notes: ReadonlyArray<Annotation>): number =>
  new Set(notes.flatMap((note) => (note.anchor._tag === "Block" ? [] : [note.anchor.path]))).size

/** The notes of each file, by path. */
export const notesByPath = <N extends { readonly note: Annotation }>(
  notes: ReadonlyArray<N>,
): ReadonlyMap<string, ReadonlyArray<N>> => {
  const found = new Map<string, Array<N>>()
  for (const one of notes) {
    const path = notePathOf(one.note)
    if (path === null) continue
    const list = found.get(path) ?? []
    list.push(one)
    found.set(path, list)
  }
  return found
}

/**
 * The draft's notes in the order `n` and `p` go through them: the order of the list of files
 * (`paths`), then the line, a note on the whole file before those on its lines. Notes on files the
 * list does not show come last, by path.
 */
export const notesInOrder = <N extends { readonly note: Annotation }>(
  paths: ReadonlyArray<string>,
  notes: ReadonlyArray<N>,
): ReadonlyArray<N> => {
  const rank = new Map(paths.map((path, index) => [path, index]))
  const keyOf = (one: N) => {
    const path = notePathOf(one.note) ?? ""
    const anchor = one.note.anchor
    return {
      rank: rank.get(path) ?? paths.length,
      path,
      line: anchor._tag === "Lines" ? anchor.start : 0,
    }
  }
  return notes.toSorted((a, b) => {
    const left = keyOf(a)
    const right = keyOf(b)
    return (
      left.rank - right.rank ||
      (left.path < right.path ? -1 : left.path > right.path ? 1 : 0) ||
      left.line - right.line
    )
  })
}

/** The note after (`by` 1) or before (`by` -1) the note `current` in `order`, wrapping around. */
export const stepNote = <N extends { readonly note: Annotation }>(
  order: ReadonlyArray<N>,
  current: string | null,
  by: 1 | -1,
): N | null => {
  if (order.length === 0) return null
  const at = order.findIndex((one) => one.note.id === current)
  if (at === -1) return (by === 1 ? order[0] : order[order.length - 1]) ?? null
  return order[(at + by + order.length) % order.length] ?? null
}

/** A new note's id: 20 characters of a random UUID, as `NoteId` reads it. */
export const noteIdOf = (uuid: string): string => uuid.replaceAll("-", "").slice(0, 20)

/** The checkout a session works in: its worktree, or its folder. */
const checkoutOf = (session: Pick<Session, "cwd" | "worktree">): string =>
  session.worktree?.path ?? session.cwd

/**
 * How many of `open` (the open sessions) but `session` itself work in the same checkout, or in a
 * folder of it: their changes show in its review too. Pure.
 */
export const othersInCheckout = (
  session: Pick<Session, "id" | "cwd" | "worktree">,
  open: ReadonlyArray<Pick<Session, "id" | "cwd" | "worktree">>,
): number => {
  const mine = checkoutOf(session)
  const within = (a: string, b: string) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
  return open.filter((one) => one.id !== session.id && within(checkoutOf(one), mine)).length
}

/** What became of a note's lines since Claude got it, as the round's panel tells it. */
export type Verdict =
  | "applied"
  | "changed"
  | "changedAround"
  | "untouched"
  | "removed"
  | "restored"
  | "unread"

/** Two texts of lines are the same, but for spaces at the end of a line and `\r`. */
const sameLines = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a.length === b.length && a.every((line, index) => line.trimEnd() === b[index]?.trimEnd())

/**
 * The verdict of a note of a round, from where its lines are now (`place`, followed from what
 * Claude found when it got the note, `note.from`) and whether its file changed since then
 * (`fileChanged`, `null` when Daive cannot tell). Pure.
 *
 * | Since Claude got the note                       | Verdict          |
 * |-------------------------------------------------|------------------|
 * | its lines are replaced by my suggestion         | `applied`        |
 * | its lines changed                               | `changed`        |
 * | its lines are there, their neighbours changed   | `changedAround`  |
 * | its lines are there (the file changed or not)   | `untouched`      |
 * | its lines are gone, or were already             | `removed`        |
 * | removed lines it is on are back                 | `restored`       |
 */
export const verdictOf = (
  note: Pick<ReviewNote, "note" | "from">,
  place: NotePlacement,
  fileChanged: boolean | null,
): Verdict => {
  const { from } = note
  if (from === null) return "removed"
  if (place._tag === "Unread") return "unread"
  const { suggestion } = note.note
  if (from._tag === "File" || from._tag === "Block") {
    if (place._tag === "Gone") return "removed"
    return from._tag === "File" && fileChanged === true ? "changed" : "untouched"
  }
  if (from.side === "old") return place._tag === "Back" ? "restored" : "untouched"
  switch (place._tag) {
    case "Changed":
      return suggestion !== null &&
        suggestion !== "" &&
        sameLines(place.now, suggestion.split("\n").map(quotedLineOf))
        ? "applied"
        : "changed"
    case "Gone":
      return suggestion === "" ? "applied" : "removed"
    case "Here":
      return place.near ? "changedAround" : "untouched"
    case "Back":
      return "restored"
  }
}

/**
 * What the panel warns of when Claude says a note is done and its lines are untouched: the file
 * did not change at all (`unchangedFile`, the contradiction), or it changed elsewhere
 * (`linesUntouched`, maybe a fix away from the lines); `null` otherwise. Pure.
 */
export const warningOf = (
  verdict: Verdict,
  claim: ReviewNote["claim"],
  fileChanged: boolean | null,
): "unchangedFile" | "linesUntouched" | null => {
  if (claim?.said !== "done" || verdict !== "untouched" || fileChanged === null) return null
  return fileChanged ? "linesUntouched" : "unchangedFile"
}

/** The verdicts that say the code moved for a note: what "Resolve all changed" settles. */
export const isChangedVerdict = (verdict: Verdict): boolean =>
  verdict === "applied" ||
  verdict === "changed" ||
  verdict === "changedAround" ||
  verdict === "removed" ||
  verdict === "restored"
