import {
  CONTEXT_LINES,
  type LinesAnchor,
  type NotePlacement,
  QUOTED_LINE_LIMIT,
} from "./Annotation.ts"

/**
 * Where a note's lines are in a file now, found by their text rather than by their number: a note
 * survives its lines moving, and says "changed" with the lines that took their place. Pure.
 */

/** What `followLines` reads of a `Lines` anchor. */
export type FollowedLines = Pick<
  LinesAnchor,
  "side" | "start" | "end" | "quote" | "before" | "after"
>

/**
 * A file's text as lines: split on `\n`, without the `\r` of a CRLF file nor the empty line after
 * the last newline. An empty file has none.
 */
export const linesOfText = (text: string): ReadonlyArray<string> => {
  if (text === "") return []
  const lines = text.split("\n")
  if (lines.at(-1) === "") lines.pop()
  return lines.map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))
}

/** A line as I saw it: cut to 400 characters, as the web cuts what it quotes. */
export const quotedLineOf = (line: string): string => line.slice(0, QUOTED_LINE_LIMIT)

/** A line as two are compared: cut to 400 characters, without its trailing spaces nor `\r`. */
const compared = (line: string): string => quotedLineOf(line).trimEnd()

/** A line without any space: a reindented line is the same line. */
const loose = (line: string): string => line.replace(/\s+/g, "")

/** A line that proves nothing alone (`}`, `)`): three characters or fewer. */
const isTrivial = (line: string): boolean => line.trim().length <= 3

/** Every position where `block` stands whole in `lines`, by `same`. None for an empty block. */
const positionsOf = (
  lines: ReadonlyArray<string>,
  block: ReadonlyArray<string>,
  same: (a: string, b: string) => boolean,
): ReadonlyArray<number> => {
  if (block.length === 0) return []
  const found: Array<number> = []
  for (let at = 0; at + block.length <= lines.length; at++) {
    if (block.every((line, index) => same(line, lines[at + index] ?? ""))) found.push(at)
  }
  return found
}

/** The position closest to `target`; the first of two as close. */
const nearest = (positions: ReadonlyArray<number>, target: number): number | undefined =>
  positions.reduce<number | undefined>(
    (best, at) =>
      best === undefined || Math.abs(at - target) < Math.abs(best - target) ? at : best,
    undefined,
  )

const exact = (a: string, b: string) => a === b
const looseSame = (a: string, b: string) => loose(a) === loose(b)

/**
 * Where the lines of `anchor` are in `file` (the file's lines now, `linesOfText`). In order:
 *
 * 1. its quote is found, at its place or at the closest: `Here`;
 * 2. it is found ignoring every space (reindented): `Here`;
 * 3. its context is found: `Changed`, with the lines between `before` and `after` (at most
 *    `quote.length * 3 + 20`), or as many lines as the quote when one side alone is found;
 * 4. otherwise `Gone`.
 *
 * `near` says whether the lines around them are no longer the anchor's. A quote whose lines are all
 * three characters or fewer (`}`) must touch its context, and such a context never gives
 * `Changed`. An `old` anchor (removed lines) is looked for in the file of today: found beside a
 * line of its context, `Back`; otherwise `Here` at its own lines, still removed.
 */
export const followLines = (anchor: FollowedLines, file: ReadonlyArray<string>): NotePlacement => {
  const lines = file.map(compared)
  const quote = anchor.quote.map(compared)
  const before = anchor.before.slice(-CONTEXT_LINES).map(compared)
  const after = anchor.after.slice(0, CONTEXT_LINES).map(compared)
  const target = anchor.start - 1
  const size = quote.length

  /** Whether the quote at `at` stands next to a line of its context. */
  const touches = (at: number) =>
    (before.length > 0 && at > 0 && lines[at - 1] === before.at(-1)) ||
    (after.length > 0 && lines[at + size] === after[0])

  if (anchor.side === "old") {
    const back = nearest(
      [...positionsOf(lines, quote, exact), ...positionsOf(lines, quote, looseSame)].filter(
        touches,
      ),
      target,
    )
    return back === undefined
      ? { _tag: "Here", start: anchor.start, end: anchor.end, near: false }
      : { _tag: "Back", start: back + 1, end: back + size }
  }

  const trivialQuote = quote.every(isTrivial)
  const accepted = (at: number) =>
    !trivialQuote || touches(at) || (before.length === 0 && after.length === 0)
  /** Whether the context of the anchor still stands around the quote at `at`. */
  const intact = (at: number) =>
    at - before.length >= 0 &&
    before.every((line, index) => lines[at - before.length + index] === line) &&
    after.every((line, index) => lines[at + size + index] === line) &&
    at + size + after.length <= lines.length

  for (const same of [exact, looseSame]) {
    const at = nearest(positionsOf(lines, quote, same).filter(accepted), target)
    if (at !== undefined) return { _tag: "Here", start: at + 1, end: at + size, near: !intact(at) }
  }

  const nowOf = (from: number, to: number) =>
    file.slice(from, to).map((line) => quotedLineOf(line.endsWith("\r") ? line.slice(0, -1) : line))
  const changed = (from: number, to: number): NotePlacement =>
    to <= from
      ? { _tag: "Gone" }
      : { _tag: "Changed", start: from + 1, end: to, now: nowOf(from, to) }

  // A context of lines that prove nothing alone is never found.
  const befores =
    before.length === 0 || before.every(isTrivial) ? [] : positionsOf(lines, before, exact)
  const afters =
    after.length === 0 || after.every(isTrivial) ? [] : positionsOf(lines, after, exact)
  const widest = size * 3 + 20
  const pairs = befores.flatMap((at) => {
    const end = at + before.length
    const next = afters.find((other) => other >= end && other - end <= widest)
    return next === undefined ? [] : [{ at, end, next }]
  })
  const pair = pairs.reduce<(typeof pairs)[number] | undefined>(
    (best, one) =>
      best === undefined || Math.abs(one.end - target) < Math.abs(best.end - target) ? one : best,
    undefined,
  )
  if (pair !== undefined) return changed(pair.end, pair.next)
  const lone = nearest(befores, target - before.length)
  if (lone !== undefined) {
    const from = lone + before.length
    return changed(from, Math.min(lines.length, from + size))
  }
  const upper = nearest(afters, target + size)
  if (upper !== undefined) return changed(Math.max(0, upper - size), upper)
  return { _tag: "Gone" }
}
