import type { FilterCarried } from "../../shared/index.ts"
import { type Raw, rawOf } from "./raw.ts"

/**
 * The filter of a view, as a question to its source carries it: the view's own, as it is, joined by
 * an `and` with its filled quick filters (`{ property: <id>, …condition }`), which Notion keeps
 * apart. Notion takes two levels of conditions: what does not fit is left out, and said. It only
 * ever gives more rows than the view shows, never fewer. Pure.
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

/** How many levels of `and` and `or` a filter may have. */
const LEVELS = 2

const childrenOf = (filter: unknown): ReadonlyArray<unknown> | null => {
  const raw = rawOf(filter)
  const children = raw?.and ?? raw?.or
  return Array.isArray(children) ? children : null
}

const levelsOf = (filter: unknown): number => {
  const children = childrenOf(filter)
  return children === null ? 0 : 1 + Math.max(0, ...children.map(levelsOf))
}

/** The filled ones: one that is pinned to the view without a value yet says nothing. */
const quickOf = (quickFilters: ViewConditions["quickFilters"]): ReadonlyArray<Raw> =>
  Object.entries(quickFilters).flatMap(([property, value]) => {
    const condition = rawOf(value)
    if (condition === null) return []
    const says = Object.values(condition).some((one) => Object.keys(rawOf(one) ?? {}).length > 0)
    return says ? [{ ...condition, property }] : []
  })

/** The view's own filter, less what Notion would refuse of it. */
const ownOf = (filter: Raw): Raw | null => {
  if (levelsOf(filter) <= LEVELS) return filter
  // A condition of an `and` may be left out; leaving out one of an `or` would lose rows.
  const kept = Array.isArray(filter.and)
    ? filter.and.filter((child) => levelsOf(child) < LEVELS)
    : []
  return kept.length === 0 ? null : { and: kept }
}

export const filterOfView = (view: ViewConditions): CarriedFilter => {
  const given = rawOf(view.filter)
  const quick = quickOf(view.quickFilters)
  if (given === null && quick.length === 0) return { filter: null, carried: "none" }
  const own = given === null ? null : ownOf(given)
  const whole = own === given
  if (quick.length === 0) return { filter: own, carried: whole ? "whole" : "part" }
  const joined =
    own === null ? quick : Array.isArray(own.and) ? [...own.and, ...quick] : [own, ...quick]
  const filter = { and: joined }
  return levelsOf(filter) <= LEVELS
    ? { filter, carried: whole ? "whole" : "part" }
    : { filter: own, carried: "part" }
}
