import type { Text, Value } from "@daive/sdk/contracts"
import type { DatabaseInfo, Person, PropertyInfo, PropertyValue } from "../../shared/index.ts"

/** The properties of Notion, read and written. Pure. */

/**
 * A property of a page as Notion's API gives it (`{ id, type, [type]: … }`); `null` when it is
 * not one. `info` gives a status its group.
 */
export const propertyValueOf = (_raw: unknown, _info: PropertyInfo | null): PropertyValue | null =>
  null

/** A source as Notion's API gives it (`GET /v1/data_sources/{id}`); `null` when it is not one. */
export const databaseInfoOf = (_raw: unknown): DatabaseInfo | null => null

/** A value in words, for a card, for a model and for a list: `""` when it is empty. */
export const textOfValue = (_value: PropertyValue): string => ""

/**
 * A value to write, as Notion takes it (`sent`, under the property's id) and as a card shows it; or
 * why it is not one, in my words and in English for the model, with the options there are.
 */
export type Writable =
  | { readonly _tag: "Value"; readonly value: PropertyValue; readonly sent: unknown }
  | { readonly _tag: "Refused"; readonly message: Text; readonly reason: string }

/**
 * `input`, what Claude gave for the property `info`, as a value to write. An option the property
 * does not have is refused, with the list: Daive creates none. So are a property Daive only reads,
 * a value `now` of which Notion gave a part only, and a person not among `people`.
 */
export const writableOf = (
  info: PropertyInfo,
  _input: Value,
  _known: {
    readonly now: PropertyValue | null
    readonly people: ReadonlyArray<Person>
  },
): Writable => ({
  _tag: "Refused",
  message: { literal: info.name },
  reason: "Not implemented. Nothing was written.",
})
