/**
 * The pure part of `ReferenceField`: a text that holds `{{ path }}` references, cut into
 * segments; the reference being typed at the caret; a picked one put in place.
 */

/** A `{{ path }}`, its spaces free. */
const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g

export type ReferenceSegment =
  | { readonly text: string }
  | { readonly text: string; readonly path: string; readonly known: boolean }

/** `text` cut into plain text and references, each reference told whether it leads somewhere. */
export const referenceSegments = (
  text: string,
  known: (path: string) => boolean,
): ReadonlyArray<ReferenceSegment> => {
  const segments: Array<ReferenceSegment> = []
  let start = 0
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match.index > start) segments.push({ text: text.slice(start, match.index) })
    const path = match[1] ?? ""
    segments.push({ text: match[0], path, known: known(path) })
    start = match.index + match[0].length
  }
  if (start < text.length) segments.push({ text: text.slice(start) })
  return segments
}

/**
 * The reference I am typing before `caret` of `text`: where its `{{` is, and what follows it, if
 * nothing closed it since.
 */
export const openReference = (
  text: string,
  caret: number,
): { readonly from: number; readonly query: string } | null => {
  const before = text.slice(0, caret)
  const from = before.lastIndexOf("{{")
  if (from === -1) return null
  const typed = before.slice(from + 2)
  return /[{}\n]/.test(typed) ? null : { from, query: typed.trim() }
}

/**
 * `text` with `{{ path }}` from `from` to `to`, and the caret after it. What closed a reference
 * right after `to` goes too: the reference picked replaces the one I was typing, whole.
 */
export const insertReference = (
  text: string,
  from: number,
  to: number,
  path: string,
): { readonly text: string; readonly caret: number } => {
  const closing = /^[^{}\n]*\}\}/.exec(text.slice(to))?.[0] ?? ""
  const reference = `{{ ${path} }}`
  return {
    text: text.slice(0, from) + reference + text.slice(to + closing.length),
    caret: from + reference.length,
  }
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** The groups whose label, with an item's path or label, hold every word of `query`. */
export const filterReferenceGroups = <
  G extends {
    readonly label: string
    readonly items: ReadonlyArray<{ readonly path: string; readonly label?: string | undefined }>
  },
>(
  groups: ReadonlyArray<G>,
  query: string,
): ReadonlyArray<G> => {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return groups
  return groups.flatMap((group) => {
    const items = group.items.filter((item) => {
      const text = fold(`${group.label} ${item.path} ${item.label ?? ""}`)
      return words.every((word) => text.includes(word))
    })
    return items.length === 0 ? [] : [{ ...group, items }]
  })
}
