/**
 * Which lines of a file are still the ones Claude wrote, and the trail they are read from. Pure:
 * the extension runs it on what the editor holds, the tests on text. Silent whenever it is not
 * sure: a line it marks always holds what its edit wrote.
 */
import type { WireEdit } from "./wire.ts"

/** Lines `from` to `to` (from 1, both in) are still what `edit` wrote. */
export interface Mark {
  readonly from: number
  readonly to: number
  readonly edit: WireEdit
}

/** The most lines of a side the longest common subsequence compares: past it, nothing is marked. */
export const LCS_MAX_LINES = 2_000

/** The fewest characters that are not spaces a run of lines needs to be looked for on its own. */
export const RUN_MIN_USEFUL = 8

/** The lines of `text`, CRLF read as LF; a text that ends with a line's end has no line after it. */
export const linesOfText = (text: string): ReadonlyArray<string> => {
  if (text === "") return []
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  if (lines.at(-1) === "") lines.pop()
  return lines
}

const trimEnd = (line: string) => line.replace(/\s+$/, "")

/**
 * The indexes of `after`'s lines that are not in `before`: those out of their longest common
 * subsequence (trailing spaces ignored). `null` when a side has more than `LCS_MAX_LINES` lines.
 */
export const writtenLinesOf = (
  before: ReadonlyArray<string>,
  after: ReadonlyArray<string>,
): ReadonlySet<number> | null => {
  if (before.length > LCS_MAX_LINES || after.length > LCS_MAX_LINES) return null
  const a = before.map(trimEnd)
  const b = after.map(trimEnd)
  const width = b.length + 1
  // lengths[i * width + j]: the longest common subsequence of a[i..] and b[j..].
  const lengths = new Uint16Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i * width + j] =
        a[i] === b[j]
          ? (lengths[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(lengths[(i + 1) * width + j] ?? 0, lengths[i * width + j + 1] ?? 0)
    }
  }
  const kept = new Set<number>()
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.add(j)
      i++
      j++
    } else if ((lengths[(i + 1) * width + j] ?? 0) >= (lengths[i * width + j + 1] ?? 0)) i++
    else j++
  }
  const written = new Set<number>()
  for (let line = 0; line < b.length; line++) if (!kept.has(line)) written.add(line)
  return written
}

/**
 * Whether a line of the file holds line `index` of a block of `size` lines: the first may start
 * inside a line (the file's line ends with it), the last may end inside one (it starts with it), a
 * block of one line may sit anywhere in it; the others are the whole line. Trailing spaces ignored.
 */
const holds = (fileLine: string, blockLine: string, index: number, size: number): boolean => {
  const line = trimEnd(fileLine)
  const wanted = trimEnd(blockLine)
  // An empty line is one whole: read as the end of another, it would be anywhere.
  if (wanted === "") return line === ""
  if (size === 1) return line.includes(wanted)
  if (index === 0) return line.endsWith(wanted)
  if (index === size - 1) return line.startsWith(wanted)
  return line === wanted
}

/**
 * Where lines `from` to `to` (indexes, both in) of `block` sit in `lines`: the index of the file's
 * line that holds `from`, at each place.
 */
const placesOf = (
  lines: ReadonlyArray<string>,
  block: ReadonlyArray<string>,
  from: number,
  to: number,
): ReadonlyArray<number> => {
  const length = to - from + 1
  const places: Array<number> = []
  for (let start = 0; start + length <= lines.length; start++) {
    let all = true
    for (let k = 0; k < length && all; k++) {
      all = holds(lines[start + k] ?? "", block[from + k] ?? "", from + k, block.length)
    }
    if (all) places.push(start)
  }
  return places
}

/** The runs of consecutive indexes of `written`, in order, each `[from, to]`. */
const runsOf = (written: ReadonlySet<number>): ReadonlyArray<readonly [number, number]> => {
  const sorted = [...written].sort((a, b) => a - b)
  const runs: Array<readonly [number, number]> = []
  for (const index of sorted) {
    const last = runs.at(-1)
    if (last !== undefined && last[1] === index - 1) runs[runs.length - 1] = [last[0], index]
    else runs.push([index, index])
  }
  return runs
}

const usefulOf = (lines: ReadonlyArray<string>, from: number, to: number): number => {
  let count = 0
  for (let k = from; k <= to; k++) count += (lines[k] ?? "").replace(/\s/g, "").length
  return count
}

/** The content of the file as the trail knows it whole after `edit`, `null` when it cannot. */
const knownAfter = (known: string | null, edit: WireEdit): string | null => {
  if (edit.tool === "Write") return edit.after.replace(/\r\n/g, "\n")
  if (known === null || edit.before === null || edit.before === "") return null
  const before = edit.before.replace(/\r\n/g, "\n")
  const after = edit.after.replace(/\r\n/g, "\n")
  const first = known.indexOf(before)
  if (first === -1) return null
  if (edit.everywhere) return known.split(before).join(after)
  if (known.indexOf(before, first + 1) !== -1) return null
  return known.slice(0, first) + after + known.slice(first + before.length)
}

/**
 * The lines of `edit.after` it wrote (indexes): for an `Edit` those its `before` did not have; for
 * a `Write` that created the file, all; for one that replaced it, those its last content known
 * whole (`known`) did not have, and none when it is not known.
 */
const writtenOf = (edit: WireEdit, known: string | null): ReadonlySet<number> => {
  const after = linesOfText(edit.after)
  if (edit.tool === "Write") {
    if (edit.created) return new Set(after.keys())
    if (known === null) return new Set()
    return writtenLinesOf(linesOfText(known), after) ?? new Set()
  }
  return writtenLinesOf(linesOfText(edit.before ?? ""), after) ?? new Set()
}

/**
 * Which lines of `text` are still the ones Claude wrote, by `edits` of this file (any order: they
 * are replayed from the oldest, and the latest wins on a line):
 *
 * 1. the lines an edit wrote (`writtenOf`);
 * 2. its whole `after` found once in `text`: its written lines there; found more than once, none,
 *    unless it replaced every occurrence (`everywhere`), then at each;
 * 3. not found: each run of its written lines with `RUN_MIN_USEFUL` characters or more found once,
 *    else each line of it with as many found once. It follows a block moved or half rewritten.
 */
export const marksOf = (text: string, edits: ReadonlyArray<WireEdit>): ReadonlyArray<Mark> => {
  const lines = linesOfText(text)
  const ordered = [...edits].sort((a, b) => a.at - b.at || a.seq - b.seq || a.part - b.part)
  const owner: Array<number> = new Array<number>(lines.length).fill(-1)
  let known: string | null = null
  ordered.forEach((edit, index) => {
    const written = writtenOf(edit, known)
    known = knownAfter(known, edit)
    if (written.size === 0) return
    const block = linesOfText(edit.after)
    const mark = (at: number, from: number, to: number) => {
      for (let k = from; k <= to; k++) {
        if (written.has(k) && at + k - from < lines.length) owner[at + k - from] = index
      }
    }
    const whole = placesOf(lines, block, 0, block.length - 1)
    if (whole.length === 1 || (whole.length > 1 && edit.everywhere)) {
      for (const at of whole) mark(at, 0, block.length - 1)
      return
    }
    if (whole.length > 1) return
    for (const [from, to] of runsOf(written)) {
      if (usefulOf(block, from, to) < RUN_MIN_USEFUL) continue
      const run = placesOf(lines, block, from, to)
      if (run.length === 1) {
        mark(run[0] ?? 0, from, to)
        continue
      }
      if (run.length > 1 || from === to) continue
      for (let k = from; k <= to; k++) {
        if (usefulOf(block, k, k) < RUN_MIN_USEFUL) continue
        const one = placesOf(lines, block, k, k)
        if (one.length === 1) mark(one[0] ?? 0, k, k)
      }
    }
  })
  const marks: Array<Mark> = []
  for (let line = 0; line < owner.length; line++) {
    const index = owner[line] ?? -1
    const edit = ordered[index]
    if (edit === undefined) continue
    const last = marks.at(-1)
    if (last !== undefined && last.edit === edit && last.to === line) {
      marks[marks.length - 1] = { ...last, to: line + 1 }
    } else marks.push({ from: line + 1, to: line + 1, edit })
  }
  return marks
}

/** The mark that holds line `line` (from 1), if any. */
export const markAt = (marks: ReadonlyArray<Mark>, line: number): Mark | undefined =>
  marks.find((mark) => mark.from <= line && line <= mark.to)

/**
 * Where the lines of the call `toolUse` are now: from the first line of its marks to the last;
 * `null` when none is left.
 */
export const linesOfCall = (
  marks: ReadonlyArray<Mark>,
  toolUse: string,
): { readonly from: number; readonly to: number } | null => {
  const own = marks.filter((mark) => mark.edit.toolUse === toolUse)
  if (own.length === 0) return null
  return {
    from: Math.min(...own.map((mark) => mark.from)),
    to: Math.max(...own.map((mark) => mark.to)),
  }
}

/**
 * The file as it was before `edit`: `text` with its `after` put back to its `before`, when it is
 * there once; `null` otherwise.
 */
export const beforeTextOf = (text: string, edit: WireEdit): string | null => {
  const now = text.replace(/\r\n/g, "\n")
  const after = edit.after.replace(/\r\n/g, "\n")
  if (after === "") return null
  const at = now.indexOf(after)
  if (at === -1 || now.indexOf(after, at + 1) !== -1) return null
  const before = edit.tool === "Write" ? "" : (edit.before ?? "").replace(/\r\n/g, "\n")
  return now.slice(0, at) + before + now.slice(at + after.length)
}

/** The most of the trail a window keeps, in bytes: the oldest edits go past it. */
export const TRAIL_KEPT_MAX = 4 * 1024 * 1024

/** The trail a window keeps: edits of its sessions, the oldest first, and the sessions' titles. */
export interface Trail {
  readonly edits: ReadonlyArray<{ readonly edit: WireEdit; readonly size: number }>
  readonly titles: Readonly<Record<string, string>>
  readonly size: number
}

export const EMPTY_TRAIL: Trail = { edits: [], titles: {}, size: 0 }

/** What tells one edit from another: its session, its call and its part. */
export const editKeyOf = (edit: WireEdit) =>
  `${edit.session}\u0000${edit.toolUse}\u0000${edit.part}`

/**
 * The trail once `message` came: a `reset` forgets what it had of the session first (Daive replays
 * it whole); an edit it has already is replaced. Past `max` bytes, the oldest edits go.
 */
export const keepTrail = (
  trail: Trail,
  message: {
    readonly session: string
    readonly title: string
    readonly reset: boolean
    readonly edits: ReadonlyArray<WireEdit>
  },
  max: number = TRAIL_KEPT_MAX,
): Trail => {
  const fresh = new Set(message.edits.map(editKeyOf))
  const kept = trail.edits.filter(
    ({ edit }) =>
      !(message.reset && edit.session === message.session) && !fresh.has(editKeyOf(edit)),
  )
  const all = [
    ...kept,
    ...message.edits.map((edit) => ({
      edit,
      size: Buffer.byteLength(JSON.stringify(edit), "utf8"),
    })),
  ].sort((a, b) => a.edit.at - b.edit.at || a.edit.seq - b.edit.seq || a.edit.part - b.edit.part)
  let size = all.reduce((sum, { size }) => sum + size, 0)
  let start = 0
  while (size > max && start < all.length) {
    size -= all[start]?.size ?? 0
    start++
  }
  return {
    edits: all.slice(start),
    titles: { ...trail.titles, [message.session]: message.title },
    size,
  }
}

/** The edits of the trail on `file`, the oldest first. */
export const editsOn = (trail: Trail, file: string): ReadonlyArray<WireEdit> =>
  trail.edits.filter(({ edit }) => edit.file === file).map(({ edit }) => edit)
