import {
  type FieldType,
  type InputSpec,
  isBuiltinField,
  isListType,
  type LabelledRef,
  literal,
  type OperationPreview,
  type OutputSpec,
  type RecordType,
  type Text,
  type Value,
  valueIssues,
} from "@daive/sdk/contracts"
import { StoresMessages } from "../../messages.ts"
import { type Item, itemTitle, lineOf, type Values } from "../../shared/items.ts"
import { EVERYTHING, type Filter, type ItemsQuery, MOST_ITEMS } from "../../shared/query.ts"
import { fieldLabelText, filterShapeOf, singularOf, titleFieldOf } from "../../shared/store.ts"
import type { OpenStore } from "../application/Stores.ts"
import { filtersFor, indexesOf } from "./query.ts"

/** What the code and the models exchange with a store: its shapes, its previews. Pure. */

const t = StoresMessages.text

/** The kind of a store's items as targets, as the rest of Daive names it. */
export const wholeKind = (store: string): string => `stores.${store}`

/** A field as a field of the target: one named as a built-in of every target says it is the item's. */
export const targetFieldName = (name: string): string =>
  isBuiltinField(name) ? `item_${name}` : name

export const refOf = (store: OpenStore, item: Item): LabelledRef => ({
  kind: wholeKind(store.name),
  id: item.id,
  label: itemTitle(item, store.type, titleFieldOf(store.type, store.document)),
})

/** The type of what may lack some of its fields: a change, or an item the schema no longer fits. */
export const partialOf = (type: RecordType): RecordType => {
  const { required: _required, named: _named, seen: _seen, ...rest } = type
  return rest
}

/** The values of an item that fit the schema: what is given to who trusts its types. */
export const fittingValues = (type: RecordType, values: Values): Values =>
  Object.fromEntries(
    Object.entries(type.record).flatMap(([name, field]) => {
      const value = values[name]
      return value === undefined || valueIssues(field, value).length > 0 ? [] : [[name, value]]
    }),
  )

/** An item as code reads it. */
export const givenItem = (type: RecordType, item: Item) => ({
  id: item.id,
  createdAt: new Date(item.createdAt).toISOString(),
  updatedAt: new Date(item.updatedAt).toISOString(),
  values: fittingValues(type, item.values),
})

export const itemTypeFor = (type: RecordType): FieldType => ({
  record: {
    id: "string",
    createdAt: "datetime",
    updatedAt: "datetime",
    values: partialOf(type),
  },
  required: ["id", "createdAt", "updatedAt", "values"],
})

// ——— What a list function takes ———

const recordOf = (type: RecordType, names: ReadonlyArray<string>): RecordType => ({
  record: Object.fromEntries(
    names.flatMap((name) => {
      const field = type.record[name]
      return field === undefined ? [] : [[name, isListType(field) ? field.list : field]]
    }),
  ),
})

export const listInputs = ({ type, document }: OpenStore): ReadonlyArray<InputSpec> => {
  const indexes = indexesOf(type, document)
  const ranges = indexes.filter((name) => {
    const field = type.record[name]
    return field !== undefined && filterShapeOf(field) === "range"
  })
  const optional = (name: string, of: FieldType, label: Text, help?: Text): InputSpec => ({
    name,
    type: of,
    label,
    ...(help === undefined ? {} : { help }),
    required: false,
  })
  return [
    optional("search", "string", t("fn.search"), t("fn.searchHelp")),
    // An object of no field is any object: a store without an index takes none.
    ...(indexes.length === 0
      ? []
      : [optional("where", recordOf(type, indexes), t("fn.where"), t("fn.whereHelp"))]),
    ...(ranges.length === 0
      ? []
      : [
          optional("from", recordOf(type, ranges), t("fn.from"), t("fn.fromHelp")),
          optional("to", recordOf(type, ranges), t("fn.to"), t("fn.toHelp")),
        ]),
    optional("offset", "integer", t("fn.offset"), t("fn.offsetHelp")),
    optional("limit", "integer", t("fn.limit"), t("fn.limitHelp", { n: MOST_ITEMS })),
  ]
}

const recordIn = (value: Value | undefined): Values =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Values) : {}

/** The query that what a list function was given asks. */
export const queryOf = (type: RecordType, input: Values, limit: number): ItemsQuery => {
  const from = recordIn(input.from)
  const to = recordIn(input.to)
  const end = (value: Value | undefined): string | undefined =>
    value === undefined || value === null ? undefined : String(value)
  const ranges = [...new Set([...Object.keys(from), ...Object.keys(to)])].map((field): Filter => {
    const [first, last] = [end(from[field]), end(to[field])]
    return {
      field,
      ...(first === undefined ? {} : { from: first }),
      ...(last === undefined ? {} : { to: last }),
    }
  })
  return {
    ...EVERYTHING,
    search: typeof input.search === "string" ? input.search : "",
    filters: [...filtersFor(type, recordIn(input.where)), ...ranges],
    offset: typeof input.offset === "number" ? input.offset : 0,
    limit: typeof input.limit === "number" ? input.limit : limit,
  }
}

export const output = (
  name: string,
  type: FieldType,
  label: Text,
  description: string,
  required = true,
): OutputSpec => ({ name, type, label, description, required })

// ——— What a card shows ———

/** The longest a value is on a card: it is there to be recognised, the item's page has it whole. */
const CARD_VALUE = 2_000

const factOf = (type: RecordType, name: string, value: string) => ({
  label: Object.hasOwn(type.record, name) ? fieldLabelText(type, name) : literal(name),
  value: value.length > CARD_VALUE ? `${value.slice(0, CARD_VALUE)}…` : value,
})

const words = (type: RecordType, name: string, value: Value | undefined): string =>
  lineOf(value, type.record[name]) || "—"

const cardOf = (
  store: OpenStore,
  operation: string,
  label: Text,
  item: Item | null,
  facts: OperationPreview["facts"],
): OperationPreview => ({
  operation: `stores.${operation}`,
  label,
  target: item === null ? null : refOf(store, item),
  text: null,
  facts,
})

const named = (store: OpenStore) => ({ name: singularOf(store.name, store.document) })

export const addPreview = (store: OpenStore, values: Values): OperationPreview =>
  cardOf(
    store,
    "add",
    t("card.add", named(store)),
    null,
    Object.entries(values).map(([name, value]) =>
      factOf(store.type, name, words(store.type, name, value)),
    ),
  )

/** Each field that changes, as it was and as it would be. */
export const updatePreview = (
  store: OpenStore,
  item: Item | null,
  values: Values,
): OperationPreview =>
  cardOf(
    store,
    "update",
    t("card.update", named(store)),
    item,
    Object.entries(values).map(([name, value]) =>
      factOf(
        store.type,
        name,
        `${words(store.type, name, item?.values[name])} → ${words(store.type, name, value)}`,
      ),
    ),
  )

export const removePreview = (store: OpenStore, item: Item): OperationPreview =>
  cardOf(store, "remove", t("card.remove", named(store)), item, [])
