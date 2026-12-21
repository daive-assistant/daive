import {
  type Annotation,
  CONTEXT_LINES,
  type NotePlacement,
  QUOTE_LINES_LIMIT,
  quotedLineOf,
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
