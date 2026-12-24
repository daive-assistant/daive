import { isRequiredField, type RecordType } from "@daive/sdk/contracts"
import {
  isColumn,
  isShort,
  type ListLayout,
  type PlacedField,
  type Section,
  type StoreDocument,
  suggestedIndexes,
  titleFieldOf,
} from "./store.ts"

/**
 * How the items of a store show, once its layouts are read against its schema as it is now: what
 * the schema lost is left out, and what I arranged nothing of is made up. Pure: the pages, the
 * previews and the tests read the same.
 */

/** How many columns a list has when I chose none. */
const COLUMNS = 4

const isLong = (type: RecordType, field: string): boolean => {
  const one = type.record[field]
  return one !== undefined && !isShort(one)
}

/** `sections` with each field once, those the schema has. */
export const known = (
  type: RecordType,
  sections: ReadonlyArray<Section>,
): ReadonlyArray<Section> => {
  const seen = new Set<string>()
  return sections.map((section) => ({
    ...section,
    fields: section.fields.filter(({ field }) => {
      if (!Object.hasOwn(type.record, field) || seen.has(field)) return false
      seen.add(field)
      return true
    }),
  }))
}

/** The fields no section holds. */
export const unplacedIn = (
  type: RecordType,
  sections: ReadonlyArray<Section>,
): ReadonlyArray<string> => {
  const placed = new Set(sections.flatMap((one) => one.fields.map(({ field }) => field)))
  return Object.keys(type.record).filter((name) => !placed.has(name))
}

/** Short fields side by side, long ones on a line of their own. */
export const placed = (type: RecordType, field: string): PlacedField =>
  isLong(type, field) ? { field } : { field, width: "half" }

const without = (sections: ReadonlyArray<Section>): ReadonlyArray<Section> =>
  sections.filter((one) => one.fields.length > 0)

/**
 * The form of an item. A field that must hold a value and that no section has is added at the end:
 * an item could not be saved without it.
 */
export const formOf = (type: RecordType, document: StoreDocument): ReadonlyArray<Section> => {
  if (document.form === undefined) {
    return [{ fields: Object.keys(type.record).map((name) => placed(type, name)) }]
  }
  const sections = known(type, document.form)
  const missing = unplacedIn(type, sections).filter((name) => isRequiredField(type, name))
  return without([...sections, { fields: missing.map((name) => placed(type, name)) }])
}

/**
 * The page of an item: its long texts in the middle, the rest beside them. `wide`: its schema with
 * the paths I arranged (`widened`).
 */
export const pageOf = (
  type: RecordType,
  document: StoreDocument,
  wide: RecordType = type,
): ReadonlyArray<Section> => {
  if (document.page !== undefined) return without(known(wide, document.page))
  const title = titleFieldOf(type, document)
  const names = Object.keys(type.record).filter((name) => name !== title)
  const long = names.filter((name) => isLong(type, name))
  const short = names.filter((name) => !isLong(type, name))
  if (long.length === 0) return without([{ fields: short.map((name) => placed(type, name)) }])
  return without([
    { fields: long.map((field) => ({ field })) },
    { aside: true, fields: short.map((field) => ({ field })) },
  ])
}

/**
 * The list of the items: the columns after the title, what sorts items in groups first. `wide`: its
 * schema with the paths I arranged (`widened`).
 */
export const listOf = (
  type: RecordType,
  document: StoreDocument,
  wide: RecordType = type,
): ListLayout => {
  const title = titleFieldOf(type, document)
  if (document.list !== undefined) {
    const columns = [...new Set(document.list.columns)].filter((name) => {
      const field = wide.record[name]
      return field !== undefined && name !== title && isColumn(field)
    })
    return { ...document.list, columns }
  }
  const shown = (name: string): boolean => {
    const field = type.record[name]
    return field !== undefined && name !== title && isShort(field)
  }
  const first = suggestedIndexes(type)
  const names = [...first, ...Object.keys(type.record).filter((name) => !first.includes(name))]
  return { layout: "table", columns: names.filter(shown).slice(0, COLUMNS) }
}

/** What the list and the page of a store show, paths included, for `widened`. */
export const shownPaths = (document: StoreDocument): ReadonlyArray<string> => [
  ...new Set([
    ...(document.list?.columns ?? []),
    ...(document.page ?? []).flatMap((one) => one.fields.map(({ field }) => field)),
  ]),
]
