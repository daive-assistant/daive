import {
  type FieldType,
  type Issue,
  isLabelledRef,
  isListType,
  type RecordType,
  textOf,
  Value,
  valueIssues,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/** What an item holds, by field of the schema. One that holds nothing is not there. */
export const Values = Schema.Record(Schema.String, Value)
export type Values = typeof Values.Type

/** An item of a store. */
export const Item = Schema.Struct({
  id: Schema.String,
  /** Epoch ms. */
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  values: Values,
  /** Something written by anyone was read by whoever wrote it: its texts are read as such. */
  outside: Schema.optionalKey(Schema.Literal(true)),
})
export type Item = typeof Item.Type

/** An item's file, one each, in the plugin's data on this machine. */
export const ITEM_VERSION = 1
export const ItemFile = Schema.Struct({
  version: Schema.Literal(ITEM_VERSION),
  /** `null`: a file that did not read, set aside by `PluginFiles`. */
  item: Schema.NullOr(Item),
})

const isNothing = (value: Value | undefined): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0)

/**
 * `values` with `changes` made: a field given takes its new value, one given as nothing (`null`, an
 * empty text or list) is emptied, one left out stays. What the schema no longer names stays too: a
 * field taken back finds its values again.
 */
export const changed = (values: Values, changes: Values): Values =>
  Object.fromEntries(
    Object.entries({ ...values, ...changes }).filter(([, value]) => !isNothing(value)),
  )

/** What is wrong with an item against the schema as it is now, each at its field. */
export const itemIssues = (type: RecordType, values: Values): ReadonlyArray<Issue> =>
  valueIssues(type, values)

/** A value on one line, as a list, a filter or a search reads it. */
export const lineOf = (value: Value | undefined, type?: FieldType): string => {
  if (value === undefined || value === null) return ""
  if (Array.isArray(value)) {
    const one = type !== undefined && isListType(type) ? type.list : undefined
    return value.map((item) => lineOf(item, one)).join(", ")
  }
  return textOf(value, type).replaceAll(/\s+/g, " ").trim()
}

/** What an item is called: its title field, else its id. */
export const itemTitle = (item: Item, type: RecordType, titleField: string): string =>
  lineOf(item.values[titleField], type.record[titleField]).slice(0, 200) || item.id

/** What a value is filed under in an index: a target by its kind and id, any other as its text. */
export const keyOfValue = (value: Value): string =>
  isLabelledRef(value) ? `${value.kind} ${value.id}` : String(value)
