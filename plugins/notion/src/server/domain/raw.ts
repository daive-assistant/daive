/** What Notion's API answers, read field by field with nothing taken for granted. Pure. */

export type Raw = Readonly<Record<string, unknown>>

/** `value` as an object of JSON; `null` when it is anything else, a list included. */
export const rawOf = (value: unknown): Raw | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null

export const stringOf = (value: unknown): string | null =>
  typeof value === "string" ? value : null

export const numberOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

/** The objects of a list; whatever else it holds is left out. */
export const rawsOf = (value: unknown): ReadonlyArray<Raw> =>
  Array.isArray(value) ? value.map(rawOf).filter((one) => one !== null) : []

/** A rich text (a title, a comment, a property) as plain text: a mention is the words it shows. */
export const plainOf = (value: unknown): string =>
  rawsOf(value)
    .map((part) => stringOf(part.plain_text) ?? "")
    .join("")
