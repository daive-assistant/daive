import type { FollowUse, PropertyInfo, Use } from "../../shared/index.ts"

/** What `Follow` proposes for a database, from the types of its properties. Pure. */

/** The first `status`, `people`, `date` and `unique_id` properties, in the order Notion gives them. */
export const guessUse = (_properties: ReadonlyArray<PropertyInfo>): FollowUse => ({
  status: null,
  person: null,
  due: null,
  key: null,
})

/** What else is worth showing at first: a few choices (`select`), none that `use` names. */
export const guessShow = (
  _properties: ReadonlyArray<PropertyInfo>,
  _use: FollowUse,
): ReadonlyArray<string> => []

/** The properties `use` names that the database no longer has, or of another type now. */
export const goneOf = (
  _properties: ReadonlyArray<PropertyInfo>,
  _use: FollowUse,
): ReadonlyArray<Use> => []
