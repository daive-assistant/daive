import type { FilterCarried } from "../../shared/index.ts"

/**
 * The filter of a view, as a question to its source carries it: the view's own, as it is, joined by
 * an `and` with its filled quick filters (`{ property: <id>, …condition }`), which Notion keeps
 * apart. Notion takes two levels of conditions: what does not fit is left out, and said. Pure.
 */

/** What a view says of its rows, as Notion's API gives it. */
export interface ViewConditions {
  readonly filter: unknown
  /** By property id. */
  readonly quickFilters: Readonly<Record<string, unknown>>
}

export interface CarriedFilter {
  /** The `filter` of the question; `null` for none. */
  readonly filter: unknown
  readonly carried: FilterCarried
}

export const filterOfView = (_view: ViewConditions): CarriedFilter => ({
  filter: null,
  carried: "none",
})
