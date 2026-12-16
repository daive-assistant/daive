import type { Range } from "../data/highlightRanges.ts"

/**
 * The pure part of `Combobox`: matching options to what is typed, and moving the active option
 * with the arrows. The component only wires them to keys and to the DOM.
 */

/**
 * Lower case, without accents: "Éte" matches "ete". One character for one character: only the
 * combining marks NFD splits off go, never a character of the text (`^`, `` ` ``).
 */
export const foldText = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

export interface Matchable {
  readonly label: string
  readonly keywords?: ReadonlyArray<string> | undefined
}

export interface Ranked<O> {
  readonly option: O
  /** Where the query matched the label, for `Highlight`; empty when a keyword matched. */
  readonly ranges: ReadonlyArray<Range>
}

/** How well a label matches: 0 whole, 1 its start, 2 a word's start, 3 anywhere; null not at all. */
const scoreOf = (text: string, query: string): { score: number; at: number } | null => {
  const folded = foldText(text)
  if (folded === query) return { score: 0, at: 0 }
  if (folded.startsWith(query)) return { score: 1, at: 0 }
  const word = new RegExp(`(?:^|[\\s/_.\\-:!#@])${escapeRegExp(query)}`).exec(folded)
  if (word !== null) return { score: 2, at: word.index + (word[0].length - query.length) }
  const at = folded.indexOf(query)
  return at === -1 ? null : { score: 3, at }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The options that match `query`, best first (whole label, its start, a word's start, anywhere,
 * then a keyword), in their own order within a rank. A blank query keeps every option.
 */
export const rankOptions = <O extends Matchable>(
  options: ReadonlyArray<O>,
  query: string,
): ReadonlyArray<Ranked<O>> => {
  const wanted = foldText(query.trim())
  if (wanted === "") return options.map((option) => ({ option, ranges: [] }))
  const scored: Array<{ ranked: Ranked<O>; score: number; index: number }> = []
  options.forEach((option, index) => {
    const label = scoreOf(option.label, wanted)
    if (label !== null) {
      scored.push({
        ranked: { option, ranges: [[label.at, label.at + wanted.length]] },
        score: label.score,
        index,
      })
      return
    }
    const keyword = (option.keywords ?? []).some((word) => scoreOf(word, wanted) !== null)
    if (keyword) scored.push({ ranked: { option, ranges: [] }, score: 4, index })
  })
  return scored
    .toSorted((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.ranked)
}

/**
 * The next active option from `active` (-1: none) by `step`, skipping the disabled ones and
 * wrapping around; `first` and `last` jump. -1 when every option is disabled.
 */
export const moveActive = (
  enabled: ReadonlyArray<boolean>,
  active: number,
  step: 1 | -1 | "first" | "last",
): number => {
  const count = enabled.length
  if (count === 0) return -1
  if (step === "first") return enabled.indexOf(true)
  if (step === "last") return enabled.lastIndexOf(true)
  let at = active < 0 ? (step === 1 ? -1 : count) : active
  for (let tries = 0; tries < count; tries++) {
    at = (at + step + count) % count
    if (enabled[at] === true) return at
  }
  return -1
}

/** Adds the value when missing, removes it when there: a click on an option of a multi-select. */
export const toggleValue = <V>(values: ReadonlyArray<V>, value: V): ReadonlyArray<V> =>
  values.includes(value) ? values.filter((kept) => kept !== value) : [...values, value]

/** Whether `query` names an option already, so that "Add" is not offered for it. */
export const namesAnOption = (options: ReadonlyArray<Matchable>, query: string): boolean => {
  const wanted = foldText(query.trim())
  return options.some((option) => foldText(option.label) === wanted)
}
