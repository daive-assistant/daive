import {
  type OperationPreview,
  WOULD_INPUT_CHARS,
  WOULD_KEPT,
  WOULD_TEXT_CHARS,
  type WouldDo,
  type WouldDos,
} from "@daive/sdk/contracts"

/** What a door gives to hold, before it is numbered and cut. */
export type HeldWrite = Omit<WouldDo, "id" | "asked"> & {
  /** What was asked, when the door has no preview: written as JSON, then cut. */
  readonly input?: unknown
}

/** The mark a preview's text ends with once cut at `WOULD_TEXT_CHARS`. */
export const TEXT_CUT_MARK = "\n\n[…cut: too long to keep whole]"

/** `text` cut to `max` characters (whole code points), and whether it was. */
const cutTo = (text: string, max: number): { readonly text: string; readonly cut: boolean } => {
  const chars = Array.from(text)
  return chars.length <= max
    ? { text, cut: false }
    : { text: chars.slice(0, max).join(""), cut: true }
}

/** A text as it is kept: scrubbed of the vault's values. */
export type Scrub = (text: string) => string

const asIs: Scrub = (text) => text

/** What was asked, as JSON, scrubbed, cut at `WOULD_INPUT_CHARS`. Pure. */
export const askedOf = (
  input: unknown,
  scrub: Scrub = asIs,
): { readonly input: string; readonly cut: boolean } => {
  let json: string
  try {
    json = JSON.stringify(input) ?? "null"
  } catch {
    json = "null"
  }
  const { text, cut } = cutTo(scrub(json), WOULD_INPUT_CHARS)
  return { input: text, cut }
}

/**
 * A preview as it is kept: its text and facts scrubbed, its text cut at `WOULD_TEXT_CHARS`, saying
 * so at its end. Pure.
 */
export const previewKept = (preview: OperationPreview, scrub: Scrub = asIs): OperationPreview => {
  const facts = preview.facts.map((fact) => ({ ...fact, value: scrub(fact.value) }))
  if (preview.text === null) return { ...preview, facts }
  const { text, cut } = cutTo(scrub(preview.text), WOULD_TEXT_CHARS)
  return { ...preview, facts, text: cut ? `${text}${TEXT_CUT_MARK}` : text }
}

/**
 * `held` added to what its run held so far: numbered `<run>#<n>` (n from 1, in the order
 * held, counting those dropped), its input written as JSON and cut, its preview's text cut, both
 * scrubbed. Past `WOULD_KEPT` items, only counted (`dropped`). Pure.
 */
export const heldOn = (
  kept: WouldDos,
  held: HeldWrite,
  scrub: Scrub = asIs,
): { readonly next: WouldDos; readonly item: WouldDo } => {
  const n = kept.items.length + kept.dropped + 1
  const { input, preview, ...rest } = held
  const item: WouldDo = {
    ...rest,
    id: `${held.run}#${n}`,
    preview: preview === null ? null : previewKept(preview, scrub),
    asked: preview === null ? askedOf(input, scrub) : null,
  }
  const next =
    kept.items.length >= WOULD_KEPT
      ? { items: kept.items, dropped: kept.dropped + 1 }
      : { items: [...kept.items, item], dropped: kept.dropped }
  return { next, item }
}

/** What several runs held (a run and its steps), as one list in the order held. Pure. */
export const mergedOf = (all: ReadonlyArray<WouldDos>): WouldDos => ({
  items: all
    .flatMap((one) => one.items)
    .toSorted((a, b) => a.at - b.at || a.id.localeCompare(b.id)),
  dropped: all.reduce((sum, one) => sum + one.dropped, 0),
})
