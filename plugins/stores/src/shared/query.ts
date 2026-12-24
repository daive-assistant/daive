import { Schema } from "effect"
import { Item } from "./items.ts"
import { Sort } from "./store.ts"

/** A filter on an index: one of some values, or between two (each end counts, either may be left out). */
export const Filter = Schema.Struct({
  field: Schema.String,
  /** The keys of its values (`keyOfValue`). */
  in: Schema.optionalKey(Schema.Array(Schema.String)),
  /** A number, or the start of an ISO date, as a text. */
  from: Schema.optionalKey(Schema.String),
  to: Schema.optionalKey(Schema.String),
})
export type Filter = typeof Filter.Type

/** What is asked of a store's items. */
export const ItemsQuery = Schema.Struct({
  /** Words that must all be in the item, whatever the field. */
  search: Schema.String,
  /** All of them hold. */
  filters: Schema.Array(Filter),
  /** Only those the schema no longer fits. */
  unfit: Schema.Boolean,
  sort: Schema.NullOr(Sort),
  offset: Schema.Int,
  limit: Schema.Int,
})
export type ItemsQuery = typeof ItemsQuery.Type

/** How many items a page of the list shows, and how many a query gives at most. */
export const PAGE_SIZE = 50
export const MOST_ITEMS = 200

export const EVERYTHING: ItemsQuery = {
  search: "",
  filters: [],
  unfit: false,
  sort: null,
  offset: 0,
  limit: PAGE_SIZE,
}

/** A value of an index, and how many items the other filters leave under it. */
export const FacetValue = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  count: Schema.Int,
})
export type FacetValue = typeof FacetValue.Type

/** What the items a query keeps are, and what its filters can still say. */
export const ItemsPage = Schema.Struct({
  items: Schema.Array(Item),
  /** How many the query keeps, on all its pages. */
  total: Schema.Int,
  /** How many the store holds. */
  all: Schema.Int,
  /** How many of them the schema no longer fits. */
  unfit: Schema.Int,
  /** By index filtered by values: the most frequent first. */
  facets: Schema.Record(Schema.String, Schema.Array(FacetValue)),
})
export type ItemsPage = typeof ItemsPage.Type
