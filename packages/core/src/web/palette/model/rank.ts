/**
 * The fuzzy search of the command palette: case and accents folded, every word of the query found
 * in one of an item's texts, as a whole (a word starting with it best) or its characters in order
 * within a bounded spread; a lesser text weighs less. Pure.
 */

/** A text of an item the search reads, e.g. its title or its workspace; a lesser one weighs less. */
export interface SearchText {
  readonly text: string
  readonly weight: number
}

/** `[start, end)` in a text, in UTF-16 offsets: what `Highlight` marks. */
export type Range = readonly [number, number]

/** An item that matched, and where: by text of `textsOf`, the ranges found. */
export interface Ranked<A> {
  readonly item: A
  readonly score: number
  readonly ranges: ReadonlyArray<ReadonlyArray<Range>>
}

interface Folded {
  readonly char: string
  readonly at: number
  readonly length: number
}

/** `É` and `e` alike: lower case, without accents; quickly for ASCII. */
const foldChar = (char: string) =>
  char.charCodeAt(0) < 128
    ? char.toLowerCase()
    : char.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

/** `text` as the search compares it, character by character, each with its place in `text`. */
const fold = (text: string): ReadonlyArray<Folded> => {
  const folded: Array<Folded> = []
  let at = 0
  for (const char of text) {
    for (const part of foldChar(char)) folded.push({ char: part, at, length: char.length })
    at += char.length
  }
  return folded
}

const WORD = /[\p{L}\p{N}]/u

/** Whether a word starts at `index`: the start of the text, or after a space or a sign. */
const startsWord = (folded: ReadonlyArray<Folded>, index: number) =>
  index === 0 || !WORD.test(folded[index - 1]?.char ?? "")

/** How far apart the characters of a term may be found, beyond its length. */
const SPREAD = 8

/** What a term found as a whole is worth more than its characters found apart. */
const WHOLE_BONUS = 100

interface TermMatch {
  readonly score: number
  readonly indexes: ReadonlyArray<number>
}

/** Where `term` is in `folded`, and how well; `null` if it is not there. */
const matchTerm = (
  term: ReadonlyArray<string>,
  folded: ReadonlyArray<Folded>,
): TermMatch | null => {
  if (term.length === 0 || term.length > folded.length) return null
  let whole: number | null = null
  for (let start = 0; start + term.length <= folded.length; start++) {
    if (!term.every((char, offset) => folded[start + offset]?.char === char)) continue
    if (whole === null) whole = start
    if (startsWord(folded, start)) {
      whole = start
      break
    }
  }
  if (whole !== null) {
    const start = whole
    const score =
      WHOLE_BONUS +
      term.length * 10 +
      (start === 0 ? 40 : startsWord(folded, start) ? 25 : 0) +
      (term.length === folded.length ? 60 : 0) -
      Math.min(start, 20) / 2
    return { score, indexes: term.map((_, offset) => start + offset) }
  }
  let best: TermMatch | null = null
  for (let start = 0; start < folded.length; start++) {
    if (folded[start]?.char !== term[0]) continue
    const end = Math.min(folded.length, start + term.length + SPREAD)
    const indexes = [start]
    for (let index = start + 1; indexes.length < term.length && index < end; index++) {
      if (folded[index]?.char === term[indexes.length]) indexes.push(index)
    }
    if (indexes.length < term.length) continue
    const last = indexes.at(-1) ?? start
    // Above the most the spread takes away: the score stays positive, so a lesser text's weight
    // lowers it, never raises it.
    let score = SPREAD / 2 + 1
    indexes.forEach((index, offset) => {
      score += 1
      if (startsWord(folded, index)) score += 5
      if (offset > 0 && indexes[offset - 1] === index - 1) score += 4
    })
    score -= (last - start + 1 - term.length) / 2
    if (best === null || score > best.score) best = { score, indexes }
  }
  return best
}

/** The ranges of `text` the characters `indexes` of its folded form cover, merged. */
const rangesOf = (
  folded: ReadonlyArray<Folded>,
  indexes: Iterable<number>,
): ReadonlyArray<Range> => {
  const spans = [...new Set(indexes)]
    .map((index) => folded[index])
    .filter((char): char is Folded => char !== undefined)
    .map((char): Range => [char.at, char.at + char.length])
    .toSorted((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const [start, end] of spans) {
    const last = merged.at(-1)
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

/** The words of `query`, folded; none for an empty query. */
export const termsOf = (query: string): ReadonlyArray<ReadonlyArray<string>> =>
  query
    .split(/\s+/)
    .filter((term) => term !== "")
    .map((term) => fold(term).map(({ char }) => char))
    .filter((term) => term.length > 0)

/**
 * The items that match `query`, the best first, `limit` at most: each word of the query must be in
 * one of their texts (`textsOf`). Items that match as well keep their order in `items` (stable).
 * Nothing for an empty query.
 */
export const rankResults = <A>(
  items: ReadonlyArray<A>,
  textsOf: (item: A) => ReadonlyArray<SearchText>,
  query: string,
  limit = Number.POSITIVE_INFINITY,
): ReadonlyArray<Ranked<A>> => {
  const terms = termsOf(query)
  if (terms.length === 0) return []
  const ranked: Array<Ranked<A>> = []
  for (const item of items) {
    const texts = textsOf(item)
    const folded = texts.map(({ text }) => fold(text))
    const found = texts.map(() => new Set<number>())
    let score = 0
    let matched = true
    for (const term of terms) {
      let best: {
        readonly text: number
        readonly score: number
        readonly indexes: ReadonlyArray<number>
      } | null = null
      for (const [index, text] of folded.entries()) {
        const match = matchTerm(term, text)
        if (match === null) continue
        const weighted = match.score * (texts[index]?.weight ?? 1)
        if (best === null || weighted > best.score) {
          best = { text: index, score: weighted, indexes: match.indexes }
        }
      }
      if (best === null) {
        matched = false
        break
      }
      score += best.score
      for (const index of best.indexes) found[best.text]?.add(index)
    }
    if (matched) {
      ranked.push({
        item,
        score,
        ranges: folded.map((text, index) => rangesOf(text, found[index] ?? [])),
      })
    }
  }
  return ranked.toSorted((a, b) => b.score - a.score).slice(0, limit)
}

/**
 * Where the words of `query` stand whole in `text` (case and accents folded), the first place of
 * each: what a row's second line marks (the workspace "api" under a session found by "api").
 */
export const marksIn = (text: string, query: string): ReadonlyArray<Range> => {
  const terms = termsOf(query)
  if (terms.length === 0) return []
  const folded = fold(text)
  const found = new Set<number>()
  for (const term of terms) {
    for (let start = 0; start + term.length <= folded.length; start++) {
      if (!term.every((char, offset) => folded[start + offset]?.char === char)) continue
      for (let offset = 0; offset < term.length; offset++) found.add(start + offset)
      break
    }
  }
  return rangesOf(folded, found)
}

/** What the start of the query asks for: `>` the commands only. */
export type PaletteMode = "all" | "commands"

/** The mode a query's first character sets, and the query without it. */
export const modeOf = (query: string): { readonly mode: PaletteMode; readonly text: string } =>
  query.startsWith(">")
    ? { mode: "commands", text: query.slice(1).trimStart() }
    : { mode: "all", text: query }

/** At most `cap` of `ranked`, unless the group was expanded; and how many are left out. */
export const capResults = <A>(
  ranked: ReadonlyArray<A>,
  cap: number,
  expanded: boolean,
): { readonly shown: ReadonlyArray<A>; readonly hidden: number } =>
  expanded || ranked.length <= cap
    ? { shown: ranked, hidden: 0 }
    : { shown: ranked.slice(0, cap), hidden: ranked.length - cap }
