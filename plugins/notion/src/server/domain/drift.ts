import { type DriftField, parseAddress } from "../../shared/index.ts"

/**
 * What changed in a page since a session read it. Pure.
 *
 * Two texts are compared as they read, not as they are written. A blank more or less is no change,
 * and neither is what Notion writes its own way: it gives back `**this**` as `<b>this</b>`, `* one`
 * as `- one`, the bare address of a page as a mention of it, and the address of a file signed anew
 * at each read. Without this, every write of Daive's own would come back as someone's change.
 */

/** A page as a session was given it, or as it is now. */
export interface PageSnapshot {
  readonly title: string
  /** The name of its status; `null` without one. */
  readonly status: string | null
  /** The id of the property its status is read from, `null` for none; left out: not known. */
  readonly statusOf?: string | null
  /** Its text as Notion writes it. */
  readonly text: string
}

const linesOf = (text: string): ReadonlyArray<string> => text.split(/\r\n?|\n/)
const withoutBlanks = (text: string): string => text.replace(/\s+/g, " ").trim()

/** The address of a file, signed for an hour: what follows its `?` says who may read it, until when. */
const SIGNED =
  /(https?:\/\/[^\s?<>()"]{1,4000})\?[^\s<>()"]{0,4000}?(?:X-Amz-|expirationTimestamp=|signature=)[^\s<>()"]*/gi

const PAGE_MENTION = /<mention\s+url="(https:[^"<>]*)"[^<>]*?(?:\/>|>[^<]*<\/mention>)/g
const BARE_ADDRESS = /https:\/\/[^\s<>()[\]"'`]+/g

/** The page an address names, the same however it is written; the address itself for any other. */
const pageNamed = (address: string): string => {
  const [, start = address, end = ""] = /^(.*?)([.,;:!?]*)$/.exec(address) ?? []
  const named = parseAddress(start)
  return named === null ? address : `notion:${named.id}:${named.view ?? ""}${end}`
}

/** What stands outside code, its marks as Notion gives them back. */
const marksOf = (text: string): string =>
  text
    .replace(PAGE_MENTION, (_, address: string) => pageNamed(address))
    .replace(BARE_ADDRESS, pageNamed)
    .replace(/(?<![\\*])\*\*(?=[^\s*])(.+?)(?<=[^\s\\])\*\*/g, "<b>$1</b>")
    .replace(/(?<![\\\w])__(?=[^\s_])(.+?)(?<=[^\s\\])__(?!\w)/g, "<b>$1</b>")
    .replace(/(?<![\\*])\*(?=[^\s*])([^*]+?)(?<=[^\s\\])\*/g, "<i>$1</i>")
    .replace(/(?<![\\\w])_(?=[^\s_])([^_]+?)(?<=[^\s\\])_(?!\w)/g, "<i>$1</i>")
    .replace(/(?<!\\)~~(?=\S)(.+?)(?<=[^\s\\])~~/g, "<s>$1</s>")
    .replace(/<br\s*\/?>/gi, "<br/>")
    // An escape shows as what it escapes, but for `\<`: a tag and its text are not the same.
    .replace(/\\([!-/:;=>?@[-`{-~])/g, "$1")

const CODE = /(`+)(?!`)(.+?)(?<!`)\1(?!`)|<code>(.*?)<\/code>/g
const TABLE_EDGE = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/

/** A line outside a block of code, as it reads. */
const readingOf = (written: string): string => {
  const line = withoutBlanks(written)
  if (line.includes("|") && TABLE_EDGE.test(line)) {
    return line.replace(/\s+/g, "").replace(/-+/g, "---")
  }
  const unsigned = line.replace(SIGNED, "$1")
  let read = ""
  let from = 0
  for (const code of unsigned.matchAll(CODE)) {
    read += marksOf(unsigned.slice(from, code.index))
    read += `<code>${code[2] ?? code[3] ?? ""}</code>`
    from = code.index + code[0].length
  }
  return (read + marksOf(unsigned.slice(from)))
    .replace(/^[*+](?=\s)/, "-")
    .replace(/\\$/, "<br/>")
    .replace(/\s*([<>])\s*/g, "$1")
}

/** A line that says something: as it is, and as it reads. */
interface Line {
  readonly text: string
  readonly read: string
}

/** The lines of `text` that say something. Nothing in a block of code but its blanks is read otherwise. */
const readLinesOf = (text: string): ReadonlyArray<Line> => {
  const lines: Array<Line> = []
  let fence = ""
  for (const line of linesOf(text)) {
    const marks = /^\s*(`{3,})/.exec(line)?.[1] ?? ""
    let read = line
    if (fence !== "") {
      if (marks.length >= fence.length && line.trim() === marks) {
        fence = ""
        read = "```"
      }
    } else if (marks !== "" && !line.trim().slice(marks.length).includes("`")) {
      // Its language is left out: Notion writes `ts` for `typescript`, and `txt` for none.
      fence = marks
      read = "```"
    } else read = readingOf(line)
    const without = withoutBlanks(read)
    if (without !== "") lines.push({ text: line, read: without })
  }
  return lines
}

/** A text as it reads, whole: two lines Notion joins in one read the same. */
const wholeOf = (lines: ReadonlyArray<Line>): string =>
  lines
    .map(({ read }) => read)
    .join(" ")
    .replace(/\s*([<>])\s*/g, "$1")

const sameText = (before: ReadonlyArray<Line>, now: ReadonlyArray<Line>): boolean =>
  wholeOf(before) === wholeOf(now)

/** What moved from `before` to `now`, in the order of `DRIFT_FIELDS`. A difference of blanks is none. */
export const driftOf = (before: PageSnapshot, now: PageSnapshot): ReadonlyArray<DriftField> => {
  const moved: Array<DriftField> = []
  if (before.text !== now.text && !sameText(readLinesOf(before.text), readLinesOf(now.text))) {
    moved.push("text")
  }
  if (withoutBlanks(before.title) !== withoutBlanks(now.title)) moved.push("title")
  if (before.status !== now.status) moved.push("status")
  return moved
}

/** One line of a diff: kept, taken out or put in. */
interface Change {
  readonly sign: " " | "-" | "+"
  readonly text: string
}

/** Past so many lines taken out or put in, the part that changed is shown as replaced whole. */
const EDITS_AT_MOST = 1500

/**
 * The shortest way from `before` to `now`, line by line (Myers): their lines in order, the kept
 * ones as they are now; `null` past `EDITS_AT_MOST`.
 */
const shortest = (
  before: ReadonlyArray<Line>,
  now: ReadonlyArray<Line>,
): ReadonlyArray<Change> | null => {
  const most = Math.min(before.length + now.length, EDITS_AT_MOST)
  // `reached[k + most + 1]`: how far in `before` the diagonal `k` goes; one copy kept by edit made.
  const reached = new Int32Array(2 * most + 3)
  const trail: Array<Int32Array> = []
  const at = (state: Int32Array, center: number, k: number) => state[center + k] ?? 0
  const goesDown = (state: Int32Array, center: number, k: number, edits: number) =>
    k === -edits || (k !== edits && at(state, center, k - 1) < at(state, center, k + 1))
  const center = most + 1
  for (let edits = 0; edits <= most; edits++) {
    // What the walk back needs of the state before this edit: its diagonals, and one on each side.
    trail.push(reached.slice(center - edits - 1, center + edits + 2))
    for (let k = -edits; k <= edits; k += 2) {
      let x = goesDown(reached, center, k, edits)
        ? at(reached, center, k + 1)
        : at(reached, center, k - 1) + 1
      while (
        x < before.length &&
        x - k < now.length &&
        x - k >= 0 &&
        before[x]?.read === now[x - k]?.read
      ) {
        x++
      }
      reached[center + k] = x
      if (x < before.length || x - k < now.length) continue
      return walkBack(before, now, trail, goesDown, at)
    }
  }
  return null
}

const walkBack = (
  before: ReadonlyArray<Line>,
  now: ReadonlyArray<Line>,
  trail: ReadonlyArray<Int32Array>,
  goesDown: (state: Int32Array, center: number, k: number, edits: number) => boolean,
  at: (state: Int32Array, center: number, k: number) => number,
): ReadonlyArray<Change> => {
  const changes: Array<Change> = []
  let x = before.length
  let y = now.length
  for (let edits = trail.length - 1; edits >= 0; edits--) {
    const state = trail[edits] ?? new Int32Array()
    const k = x - y
    const down = goesDown(state, edits + 1, k, edits)
    const fromX = edits === 0 ? 0 : at(state, edits + 1, down ? k + 1 : k - 1)
    const fromY = edits === 0 ? 0 : fromX - (down ? k + 1 : k - 1)
    while (x > fromX && y > fromY) {
      x--
      y--
      changes.push({ sign: " ", text: now[y]?.text ?? "" })
    }
    if (edits === 0) break
    if (down) changes.push({ sign: "+", text: now[--y]?.text ?? "" })
    else changes.push({ sign: "-", text: before[--x]?.text ?? "" })
  }
  return changes.toReversed()
}

/** The way from `before` to `now`: what they start and end with alike is never searched. */
const changesOf = (
  before: ReadonlyArray<Line>,
  now: ReadonlyArray<Line>,
): ReadonlyArray<Change> => {
  const shorter = Math.min(before.length, now.length)
  let start = 0
  while (start < shorter && before[start]?.read === now[start]?.read) start++
  let end = 0
  while (end < shorter - start && before.at(-1 - end)?.read === now.at(-1 - end)?.read) end++
  const kept = (lines: ReadonlyArray<Line>): ReadonlyArray<Change> =>
    lines.map(({ text }) => ({ sign: " ", text }))
  const removed = before.slice(start, before.length - end)
  const added = now.slice(start, now.length - end)
  return [
    ...kept(now.slice(0, start)),
    ...(shortest(removed, added) ?? [
      ...removed.map(({ text }): Change => ({ sign: "-", text })),
      ...added.map(({ text }): Change => ({ sign: "+", text })),
    ]),
    ...kept(now.slice(now.length - end)),
  ]
}

/** How many unchanged lines are shown around a change. */
const CONTEXT = 3

/**
 * The lines that changed, as a unified patch the SDK's `parsePatch` reads; `""` when none did, so
 * exactly when `driftOf` says that the text did not move. Blank lines are left out: its numbers
 * count the lines that say something.
 */
export const patchOf = (before: string, now: string): string => {
  const [old, current] = [readLinesOf(before), readLinesOf(now)]
  if (sameText(old, current)) return ""
  const changes = changesOf(old, current)
  const patch: Array<string> = []
  let oldLine = 1
  let newLine = 1
  let index = 0
  while (index < changes.length) {
    // The hunk: from `CONTEXT` lines before a change to as many after the last one near it.
    const first = changes.findIndex(({ sign }, at) => at >= index && sign !== " ")
    if (first === -1) break
    const start = Math.max(index, first - CONTEXT)
    oldLine += start - index
    newLine += start - index
    let end = first
    for (let at = first; at < changes.length && at <= end + 2 * CONTEXT; at++) {
      if (changes[at]?.sign !== " ") end = at
    }
    const hunk = changes.slice(start, end + 1 + CONTEXT)
    const oldLines = hunk.filter(({ sign }) => sign !== "+").length
    const newLines = hunk.filter(({ sign }) => sign !== "-").length
    const from = (line: number, count: number) => `${count === 0 ? line - 1 : line},${count}`
    patch.push(`@@ -${from(oldLine, oldLines)} +${from(newLine, newLines)} @@`)
    for (const { sign, text } of hunk) patch.push(`${sign}${text}`)
    oldLine += oldLines
    newLine += newLines
    index = start + hunk.length
  }
  return patch.join("\n")
}

/** A write of Daive's own, as it changes what a session knows of the page. */
export type OwnWrite =
  | { readonly _tag: "Replace"; readonly old: string; readonly new: string }
  | { readonly _tag: "Insert"; readonly text: string; readonly after: string | null }
  | { readonly _tag: "Status"; readonly status: string | null }
  | { readonly _tag: "Title"; readonly title: string }

/** `text` with the one place where `old` is become `next`; as it was when there is none, or several. */
export const replacedOnce = (text: string, old: string, next: string): string => {
  const at = old === "" ? -1 : text.indexOf(old)
  if (at === -1 || text.indexOf(old, at + 1) !== -1) return text
  return text.slice(0, at) + next + text.slice(at + old.length)
}

/** `text` with `added` as blocks of its own after the line `after`, or at the end. */
const inserted = (text: string, added: string, after: string | null): string => {
  if (after === null) return text.trim() === "" ? added : `${text}\n\n${added}`
  const lines = linesOf(text)
  const heading = after.trim()
  const at = lines.findIndex((line) => line.trim() === heading)
  if (at === -1 || lines.findLastIndex((line) => line.trim() === heading) !== at) return text
  return [...lines.slice(0, at + 1), "", added, "", ...lines.slice(at + 1)].join("\n")
}

/**
 * What the page should be after `write`, from what the session was given: the new start, so that
 * Daive's own write is no drift and a colleague's change beside it still is. Where the session's
 * text does not say for sure where the write went, it stays as it was: the write then shows as a
 * change, rather than hiding someone's.
 */
export const expectedAfter = (before: PageSnapshot, write: OwnWrite): PageSnapshot => {
  switch (write._tag) {
    case "Replace":
      return { ...before, text: replacedOnce(before.text, write.old, write.new) }
    case "Insert":
      return { ...before, text: inserted(before.text, write.text, write.after) }
    case "Status":
      return { ...before, status: write.status }
    case "Title":
      return { ...before, title: write.title }
  }
}
