import { foldText } from "../primitives/comboboxOptions.ts"

/** A range of a text, `[start, end)` in UTF-16 units, as a search ranks it. */
export type Range = readonly [number, number]

export interface Segment {
  readonly text: string
  readonly match: boolean
}

/**
 * The text cut into plain and matched parts: ranges are sorted, clipped to the text and merged
 * when they touch, so that a ranker may give them in any order.
 */
export const segmentsOf = (text: string, ranges: ReadonlyArray<Range>): ReadonlyArray<Segment> => {
  const merged: Array<[number, number]> = []
  const sorted = ranges
    .map(([start, end]) => [Math.max(0, start), Math.min(text.length, end)] as const)
    .filter(([start, end]) => end > start)
    .toSorted((a, b) => a[0] - b[0])
  for (const [start, end] of sorted) {
    const last = merged.at(-1)
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  const segments: Array<Segment> = []
  let at = 0
  for (const [start, end] of merged) {
    if (start > at) segments.push({ text: text.slice(at, start), match: false })
    segments.push({ text: text.slice(start, end), match: true })
    at = end
  }
  if (at < text.length) segments.push({ text: text.slice(at), match: false })
  return segments
}

/**
 * Where `query` appears in `text`, accents and case aside, for `Highlight`: every match, none
 * when the query is blank or when folding the text would move its characters.
 */
export const rangesOf = (text: string, query: string): ReadonlyArray<Range> => {
  const needle = foldText(query.trim())
  if (needle === "") return []
  const folded = foldText(text)
  if (folded.length !== text.length) return []
  const ranges: Array<Range> = []
  for (
    let at = folded.indexOf(needle);
    at !== -1;
    at = folded.indexOf(needle, at + needle.length)
  ) {
    ranges.push([at, at + needle.length])
  }
  return ranges
}
