/**
 * The pure part of `ListField`: what typed or pasted text adds to a list of values. Items are
 * trimmed, empty ones dropped, duplicates (already in the list or twice in the text) kept once.
 */
export const itemsOf = (text: string): ReadonlyArray<string> =>
  text
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter((item) => item !== "")

export interface Added {
  readonly next: ReadonlyArray<string>
  /** The first item refused by `validate`, and why; it stays in the field to be fixed. */
  readonly refused: { readonly item: string; readonly reason: string } | null
}

export const addItems = (
  values: ReadonlyArray<string>,
  text: string,
  validate?: (item: string) => string | null,
): Added => {
  const next = [...values]
  for (const item of itemsOf(text)) {
    const reason = validate?.(item) ?? null
    if (reason !== null) return { next, refused: { item, reason } }
    if (!next.includes(item)) next.push(item)
  }
  return { next, refused: null }
}
