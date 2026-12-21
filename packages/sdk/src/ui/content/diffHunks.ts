import { structuredPatch } from "diff"

/**
 * The model of a diff: hunks of lines, each with its numbers in the old and the
 * new file. Pure, so that a page can build hunks from a patch (git, GitLab) or from two texts (an
 * Edit tool call) and test what it shows.
 */
export interface DiffLine {
  readonly kind: "context" | "added" | "removed"
  readonly text: string
  /** Its number in the old file; `null` for an added line, or when numbers are unknown. */
  readonly oldLine: number | null
  /** Its number in the new file; `null` for a removed line, or when numbers are unknown. */
  readonly newLine: number | null
}

export interface DiffHunk {
  /** `@@ -10,7 +10,8 @@ function name`. */
  readonly header: string
  readonly lines: ReadonlyArray<DiffLine>
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/

/**
 * The hunks of a unified diff (`git diff`, a GitLab change): file headers are skipped, and so is
 * "\ No newline at end of file". A text with no hunk gives none.
 */
export const parsePatch = (patch: string): ReadonlyArray<DiffHunk> => {
  const hunks: Array<{ header: string; lines: Array<DiffLine> }> = []
  let current: { header: string; lines: Array<DiffLine> } | null = null
  let oldAt = 0
  let newAt = 0
  // What the hunk's header announced and is not read yet: past it, lines belong to no hunk.
  let oldLeft = 0
  let newLeft = 0
  for (const raw of patch.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw
    const head = HUNK.exec(line)
    if (head !== null) {
      oldAt = Number(head[1])
      newAt = Number(head[3])
      oldLeft = head[2] === undefined ? 1 : Number(head[2])
      newLeft = head[4] === undefined ? 1 : Number(head[4])
      current = { header: line, lines: [] }
      hunks.push(current)
      continue
    }
    if (current === null || (oldLeft <= 0 && newLeft <= 0)) continue
    const sign = line[0]
    const text = line.slice(1)
    if (sign === "+") {
      current.lines.push({ kind: "added", text, oldLine: null, newLine: newAt++ })
      newLeft--
    } else if (sign === "-") {
      current.lines.push({ kind: "removed", text, oldLine: oldAt++, newLine: null })
      oldLeft--
    } else if (sign === " " || line === "") {
      // An empty line is a blank context line whose space a tool stripped.
      current.lines.push({ kind: "context", text, oldLine: oldAt++, newLine: newAt++ })
      oldLeft--
      newLeft--
    }
  }
  return hunks
}

/**
 * The hunks that turn `before` into `after`, with `context` unchanged lines around each change.
 * `firstLine` numbers the first line of `before` (an Edit replaces text in the middle of a file).
 */
export const diffHunks = (
  before: string,
  after: string,
  options: { readonly context?: number; readonly firstLine?: number } = {},
): ReadonlyArray<DiffHunk> => {
  const { context = 3, firstLine = 1 } = options
  const patch = structuredPatch("a", "b", before, after, undefined, undefined, { context })
  const shift = firstLine - 1
  return patch.hunks.map((hunk) => {
    let oldAt = hunk.oldStart + shift
    let newAt = hunk.newStart + shift
    const lines: Array<DiffLine> = []
    for (const line of hunk.lines) {
      const sign = line[0]
      const text = line.slice(1)
      if (sign === "+") lines.push({ kind: "added", text, oldLine: null, newLine: newAt++ })
      else if (sign === "-") lines.push({ kind: "removed", text, oldLine: oldAt++, newLine: null })
      else if (sign === " ")
        lines.push({ kind: "context", text, oldLine: oldAt++, newLine: newAt++ })
    }
    const header = `@@ -${hunk.oldStart + shift},${hunk.oldLines} +${hunk.newStart + shift},${hunk.newLines} @@`
    return { header, lines }
  })
}

/** How many lines a diff adds and removes. */
export const diffStats = (
  hunks: ReadonlyArray<DiffHunk>,
): { readonly added: number; readonly removed: number } => {
  let added = 0
  let removed = 0
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.kind === "added") added++
      else if (line.kind === "removed") removed++
    }
  }
  return { added, removed }
}

/** Lines shown as they are, or a run of unchanged lines folded behind one row. */
export type DiffSegment =
  | { readonly type: "lines"; readonly lines: ReadonlyArray<DiffLine> }
  | { readonly type: "fold"; readonly lines: ReadonlyArray<DiffLine> }

/**
 * Folds long runs of unchanged lines: `keep` lines stay next to each change, and a run is folded
 * only when it would hide at least `minFold` lines (a fold that hides two lines saves nothing).
 */
export const foldContext = (
  lines: ReadonlyArray<DiffLine>,
  options: { readonly keep?: number; readonly minFold?: number } = {},
): ReadonlyArray<DiffSegment> => {
  const { keep = 3, minFold = 4 } = options
  const segments: Array<DiffSegment> = []
  let shown: Array<DiffLine> = []
  const flush = () => {
    if (shown.length > 0) segments.push({ type: "lines", lines: shown })
    shown = []
  }
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line === undefined) break
    if (line.kind !== "context") {
      shown.push(line)
      index++
      continue
    }
    let end = index
    while (lines[end]?.kind === "context") end++
    const run = lines.slice(index, end)
    const atStart = index === 0
    const atEnd = end === lines.length
    const head = atStart ? 0 : keep
    const tail = atEnd ? 0 : keep
    if (run.length - head - tail >= minFold) {
      shown.push(...run.slice(0, head))
      flush()
      segments.push({ type: "fold", lines: run.slice(head, run.length - tail) })
      shown.push(...run.slice(run.length - tail))
    } else shown.push(...run)
    index = end
  }
  flush()
  return segments
}

/** One row of a side-by-side diff: the old line on the left, the new one on the right. */
export interface SplitRow {
  readonly left: DiffLine | null
  readonly right: DiffLine | null
}

/**
 * Lines paired for a side-by-side view: an unchanged line faces itself, a run of removed lines
 * faces the run of added lines that follows it, and the longer run faces blanks.
 */
export const splitRows = (lines: ReadonlyArray<DiffLine>): ReadonlyArray<SplitRow> => {
  const rows: Array<SplitRow> = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line === undefined) break
    if (line.kind === "context") {
      rows.push({ left: line, right: line })
      index++
      continue
    }
    const removed: Array<DiffLine> = []
    const added: Array<DiffLine> = []
    while (lines[index]?.kind === "removed") removed.push(lines[index++] as DiffLine)
    while (lines[index]?.kind === "added") added.push(lines[index++] as DiffLine)
    for (let at = 0; at < Math.max(removed.length, added.length); at++) {
      rows.push({ left: removed[at] ?? null, right: added[at] ?? null })
    }
  }
  return rows
}

/** The side of a line a note is on: `new` (the file now) or `old` (a removed line). */
export type DiffSide = "old" | "new"

/**
 * Where a line of a diff is, as a note names it: a removed line by its old number, any other by its
 * new one; `null` when the diff has no numbers.
 */
export const diffLineAt = (
  line: DiffLine,
): { readonly side: DiffSide; readonly line: number } | null => {
  if (line.kind === "removed")
    return line.oldLine === null ? null : { side: "old", line: line.oldLine }
  return line.newLine === null ? null : { side: "new", line: line.newLine }
}

/** The key of a line in a diff's `below`: `new:12`, `old:10`; `null` without numbers. */
export const diffLineKey = (line: DiffLine): string | null => {
  const at = diffLineAt(line)
  return at === null ? null : `${at.side}:${at.line}`
}

/** How many lines the hunks hold. */
export const diffLineCount = (hunks: ReadonlyArray<DiffHunk>): number =>
  hunks.reduce((total, hunk) => total + hunk.lines.length, 0)

/**
 * The first `max` lines of the hunks, and as many more as reach the last line whose key `keep`
 * holds (a note drawn under it is never cut away). The hunks as they are when they hold no more.
 */
export const cutHunks = (
  hunks: ReadonlyArray<DiffHunk>,
  max: number,
  keep: ReadonlySet<string> = new Set(),
): ReadonlyArray<DiffHunk> => {
  let last = -1
  let index = 0
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      const key = diffLineKey(line)
      if (key !== null && keep.has(key)) last = index
      index++
    }
  }
  const limit = Math.max(max, last + 1)
  if (index <= limit) return hunks
  const cut: Array<DiffHunk> = []
  let left = limit
  for (const hunk of hunks) {
    if (left <= 0) break
    cut.push(hunk.lines.length <= left ? hunk : { ...hunk, lines: hunk.lines.slice(0, left) })
    left -= hunk.lines.length
  }
  return cut
}
