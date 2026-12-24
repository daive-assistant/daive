import {
  type FieldType,
  isLabelledRef,
  isListType,
  type RecordType,
  type Value,
} from "@daive/sdk/contracts"
import { type Item, itemIssues, keyOfValue, lineOf, type Values } from "../../shared/items.ts"
import type { FacetValue, Filter, ItemsPage, ItemsQuery } from "../../shared/query.ts"
import {
  filterShapeOf,
  SORT_CHANGED,
  SORT_CREATED,
  type Sort,
  type StoreDocument,
} from "../../shared/store.ts"

/**
 * The indexes of a store and what a query reads in them. Pure: built again from the items when they
 * change, never written.
 */

/** The items that hold one value of an index. */
interface Entry {
  readonly value: Value
  readonly ids: ReadonlySet<string>
}

export interface ItemIndex {
  readonly type: RecordType
  /** By field, then by the key of a value (`keyOfValue`). */
  readonly fields: ReadonlyMap<string, ReadonlyMap<string, Entry>>
  /** What a search reads of each item. */
  readonly words: ReadonlyMap<string, string>
  readonly unfit: ReadonlySet<string>
}

const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()

/** The indexes of `document` the schema still has, and can be filtered by. */
export const indexesOf = (
  type: RecordType,
  document: Pick<StoreDocument, "indexes">,
): ReadonlyArray<string> =>
  [...new Set(document.indexes)].filter((name) => {
    const field = type.record[name]
    return field !== undefined && filterShapeOf(field) !== null
  })

const indexField = (items: Iterable<Item>, field: string): ReadonlyMap<string, Entry> => {
  const found = new Map<string, { readonly value: Value; readonly ids: Set<string> }>()
  for (const { id, values } of items) {
    const value = values[field]
    if (value === undefined || value === null) continue
    for (const one of (Array.isArray(value) ? value : [value]) as ReadonlyArray<Value>) {
      const key = keyOfValue(one)
      const entry = found.get(key)
      if (entry === undefined) found.set(key, { value: one, ids: new Set([id]) })
      else entry.ids.add(id)
    }
  }
  return found
}

export const indexItems = (
  items: ReadonlyMap<string, Item>,
  type: RecordType,
  document: Pick<StoreDocument, "indexes">,
): ItemIndex => {
  const all = [...items.values()]
  return {
    type,
    fields: new Map(indexesOf(type, document).map((name) => [name, indexField(all, name)])),
    words: new Map(
      all.map(({ id, values }) => [
        id,
        folded(
          Object.entries(type.record)
            .map(([name, field]) => lineOf(values[name], field))
            .join("\n"),
        ),
      ]),
    ),
    unfit: new Set(
      all.flatMap(({ id, values }) => (itemIssues(type, values).length > 0 ? [id] : [])),
    ),
  }
}

/** Whether a value of a range is between the two ends; a date is read as far as the end says. */
const between = (value: Value, { from, to }: Filter): boolean => {
  if (typeof value === "number") {
    return (
      (from === undefined || value >= Number(from)) && (to === undefined || value <= Number(to))
    )
  }
  const text = String(value)
  return (
    (from === undefined || text.slice(0, from.length) >= from) &&
    (to === undefined || text.slice(0, to.length) <= to)
  )
}

/** The items a filter keeps, read in its index. */
const keptBy = (index: ItemIndex, filter: Filter): ReadonlySet<string> => {
  const kept = new Set<string>()
  const entries = index.fields.get(filter.field) ?? new Map<string, Entry>()
  const take = (entry: Entry | undefined) => {
    for (const id of entry?.ids ?? []) kept.add(id)
  }
  if (filter.in !== undefined) for (const key of filter.in) take(entries.get(key))
  else for (const entry of entries.values()) if (between(entry.value, filter)) take(entry)
  return kept
}

/** The filters that hold every field of `where` to its value. */
export const filtersFor = (type: RecordType, where: Values): ReadonlyArray<Filter> =>
  Object.entries(where).flatMap(([field, value]): ReadonlyArray<Filter> => {
    const held = type.record[field]
    if (held === undefined || value === null) return []
    return filterShapeOf(held) === "range"
      ? [{ field, from: String(value), to: String(value) }]
      : [{ field, in: (Array.isArray(value) ? value : [value]).map((one) => keyOfValue(one)) }]
  })

const orderOf = (value: Value, type: FieldType | undefined): number | string => {
  if (typeof value === "number") return value
  if (typeof value === "boolean") return value ? 0 : 1
  // A choice is in the order its schema gives.
  if (typeof type === "object" && "choice" in type) return type.choice.indexOf(String(value))
  return isLabelledRef(value) ? value.label : String(value)
}

const compared = (a: number | string, b: number | string): number =>
  typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" })

/** The last changed first, the order of a list that says none. */
const LAST_CHANGED: Sort = { field: SORT_CHANGED, descending: true }

const sorted = (items: ReadonlyArray<Item>, type: RecordType, sort: Sort): ReadonlyArray<Item> => {
  const orderValueOf = (item: Item): Value =>
    sort.field === SORT_CREATED
      ? item.createdAt
      : sort.field === SORT_CHANGED
        ? item.updatedAt
        : (item.values[sort.field] ?? null)
  const field = type.record[sort.field]
  const way = sort.descending === true ? -1 : 1
  return items.toSorted((a, b) => {
    const [one, other] = [orderValueOf(a), orderValueOf(b)]
    // What holds nothing comes last, whichever the way.
    if (one === null || other === null) {
      return Number(one === null) - Number(other === null) || b.createdAt - a.createdAt
    }
    return way * compared(orderOf(one, field), orderOf(other, field)) || b.createdAt - a.createdAt
  })
}

/** How many values of an index a filter offers: the most frequent. */
const MOST_VALUES = 200

const facetOf = (
  type: FieldType,
  entries: ReadonlyMap<string, Entry>,
  has: (id: string) => boolean,
): ReadonlyArray<FacetValue> => {
  const one = isListType(type) ? type.list : type
  const found = new Map<string, FacetValue>()
  // Every choice of the schema is offered, those no item has too.
  if (typeof one === "object" && "choice" in one) {
    for (const key of one.choice) found.set(key, { key, label: key, count: 0 })
  }
  for (const [key, { value, ids }] of entries) {
    let count = 0
    for (const id of ids) if (has(id)) count += 1
    found.set(key, { key, label: lineOf(value, one), count })
  }
  const values = [...found.values()]
  return typeof one === "object" && "choice" in one
    ? values
    : values
        .toSorted((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        .slice(0, MOST_VALUES)
}

/** What `query` keeps of `items`, in the order it asks, else that of the store's list. */
export const runQuery = (
  items: ReadonlyMap<string, Item>,
  index: ItemIndex,
  query: ItemsQuery,
  order: Sort = LAST_CHANGED,
): ItemsPage => {
  const words = folded(query.search).split(/\s+/).filter(Boolean)
  const filters = query.filters.map((filter) => ({
    field: filter.field,
    kept: keptBy(index, filter),
  }))
  const base = [...items.keys()].filter(
    (id) =>
      (!query.unfit || index.unfit.has(id)) &&
      words.every((word) => index.words.get(id)?.includes(word) === true),
  )
  const passing = (except: string | null): ReadonlySet<string> =>
    new Set(base.filter((id) => filters.every((one) => one.field === except || one.kept.has(id))))
  const every = passing(null)
  const facets = [...index.fields].flatMap(([name, entries]) => {
    const type = index.type.record[name]
    if (type === undefined || filterShapeOf(type) !== "values") return []
    // A filter offers what the others leave, not only what it keeps already.
    const left = filters.some((one) => one.field === name) ? passing(name) : every
    return [[name, facetOf(type, entries, (id) => left.has(id))] as const]
  })
  const kept = [...every].flatMap((id) => {
    const item = items.get(id)
    return item === undefined ? [] : [item]
  })
  return {
    items: sorted(kept, index.type, query.sort ?? order).slice(
      query.offset,
      query.offset + query.limit,
    ),
    total: kept.length,
    all: items.size,
    unfit: index.unfit.size,
    facets: Object.fromEntries(facets),
  }
}
