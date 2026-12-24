import type { Value } from "@daive/sdk/contracts"
import { isField } from "./record.ts"
import type { Props } from "./statements.ts"

/** What a thing is found by: its words, how they are asked for, and which answers count. */

const textsOf = (value: Value | undefined): ReadonlyArray<string> =>
  typeof value === "string"
    ? [value]
    : Array.isArray(value)
      ? value.filter((one): one is string => typeof one === "string")
      : []

/**
 * Everything a search may find a thing by, its title first: what the full text and the embedding
 * are made of. The title and the text are there as they are, so that Neo4j can tell when a hand
 * changed one (`stale`).
 */
export const wordsOf = (props: Props): string =>
  [
    props.title,
    props.label,
    props.summary,
    props.text,
    props.tags,
    ...Object.entries(props)
      .filter(([name]) => isField(name))
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => value),
  ]
    .flatMap(textsOf)
    .filter((text) => text !== "")
    .join("\n")

/** The most words a search asks for. */
const MAX_WORDS = 24

/**
 * What was typed as a query of Neo4j's full text, or `null` when it holds no word. Only letters,
 * digits and `_` are left of it, in lower case, so that nothing in it is read as an operator; a
 * word of three letters or more finds those that start with it too. What holds a number is asked for
 * as it is written, its words side by side: `ENG-44` is not any `ENG`.
 */
export const wordsQuery = (typed: string): string | null => {
  const asked = typed
    .toLowerCase()
    .split(/\s+/)
    .flatMap((part) => {
      const words = part.match(/[\p{L}\p{N}_]+/gu) ?? []
      return words.length > 1 && words.some((word) => /^\p{N}+$/u.test(word))
        ? [`"${words.join(" ")}"`]
        : words.map((word) => (word.length < 3 ? word : `${word}^2 ${word}*`))
    })
  return asked.length === 0 ? null : [...new Set(asked)].slice(0, MAX_WORDS).join(" ")
}

/** A title without its case, its accents and its punctuation: two equal ones say the same thing. */
export const foldTitle = (title: string): string =>
  title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

/**
 * From this cosine on, a thing says what another of its type already says. Measured on embeddinggemma
 * and bge-m3, on English and French: what was said twice in other words is from 0.78 to 0.91 (one at 0.71), what
 * is another thing on the same subject at most 0.72.
 */
export const CLOSE = 0.75

/** Under this cosine, a search found nothing: the closest of what has nothing to do with it. */
const FLOOR = 0.35
/** How far from the best a thing may be and still answer the same question. */
const SPREAD = 0.2

export interface Scored {
  readonly id: string
  readonly score: number
}

/** Those of `hits`, the best first, that answer by their meaning. */
export const meant = <H extends Scored>(hits: ReadonlyArray<H>): ReadonlyArray<H> => {
  const best = hits[0]?.score ?? 0
  return hits.filter(({ score }) => score >= FLOOR && score >= best - SPREAD)
}

/** The usual constant of the reciprocal rank: the first of a list does not crush the others. */
const RANK = 60

/** The ids of `lists`, each the best first, as one list: what is high in several comes first. */
export const joinRanks = (lists: ReadonlyArray<ReadonlyArray<Scored>>): ReadonlyArray<string> => {
  const scores = new Map<string, number>()
  for (const list of lists) {
    list.forEach(({ id }, at) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RANK + at + 1))
    })
  }
  return [...scores].toSorted(([, a], [, b]) => b - a).map(([id]) => id)
}
