import {
  type CatalogSchema,
  isRequiredField,
  type RecordType,
  sampleValueOf,
  type Value,
} from "@daive/sdk/contracts"
import type { Item, Values } from "../../shared/items.ts"
import {
  itemTypeOf,
  STORE_VERSION,
  type StoreDocument,
  suggestedIndexes,
} from "../../shared/store.ts"

/** What I type of an item, by field. */
export type Draft = Readonly<Record<string, Value | undefined>>

const same = (a: Value | undefined, b: Value | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** What a new item starts with: a yes or no that must be said starts as no. */
export const blankDraft = (type: RecordType): Draft =>
  Object.fromEntries(
    Object.entries(type.record).flatMap(([name, field]) =>
      field === "boolean" && isRequiredField(type, name) ? [[name, false]] : [],
    ),
  )

/** The fields whose value is no longer that of `before`, one emptied as `null`: what a save sends. */
export const changesOf = (before: Draft, now: Draft): Values =>
  Object.fromEntries(
    [...new Set([...Object.keys(before), ...Object.keys(now)])].flatMap((name) =>
      same(before[name], now[name]) ? [] : [[name, now[name] ?? null]],
    ),
  )

/** The plural of an English word, for the title a new store is offered. */
export const pluralOf = (word: string): string =>
  /[^aeiou]y$/i.test(word)
    ? `${word.slice(0, -1)}ies`
    : /(?:s|x|z|ch|sh)$/i.test(word)
      ? `${word}es`
      : `${word}s`

/** A store of the items `schema` shapes, called `label`, before I say anything of it. */
export const storeFrom = (schema: CatalogSchema, label: string): StoreDocument => {
  const type = itemTypeOf(schema.type)
  return {
    version: STORE_VERSION,
    title: pluralOf(label),
    description: "",
    singular: label,
    schema: schema.name,
    indexes: type === null ? [] : suggestedIndexes(type),
  }
}

/** A made-up item, for the preview of a store that holds none. */
export const sampleItem = (type: RecordType, at: number): Item => ({
  id: "example",
  createdAt: at,
  updatedAt: at,
  values: sampleValueOf(type) as Values,
})
