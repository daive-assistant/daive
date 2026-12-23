import { type FollowUse, type PropertyInfo, USES, type Use } from "../../shared/index.ts"

/** What `Follow` proposes for a database, from the types of its properties. Pure. */

/** The type of property each use takes, as Notion names it. */
export const USE_TYPES: Readonly<Record<Use, string>> = {
  status: "status",
  person: "people",
  due: "date",
  key: "unique_id",
}

/** How many choices a list shows at first. */
const SHOWN_AT_FIRST = 3

/** The first `status`, `people`, `date` and `unique_id` properties, in the order Notion gives them. */
export const guessUse = (properties: ReadonlyArray<PropertyInfo>): FollowUse => {
  const first = (use: Use) =>
    properties.find((property) => property.type === USE_TYPES[use])?.id ?? null
  return {
    status: first("status"),
    person: first("person"),
    due: first("due"),
    key: first("key"),
  }
}

/** What else is worth showing at first: a few choices (`select`), none that `use` names. */
export const guessShow = (
  properties: ReadonlyArray<PropertyInfo>,
  use: FollowUse,
): ReadonlyArray<string> =>
  properties
    .filter(({ id, type }) => type === "select" && USES.every((one) => use[one] !== id))
    .slice(0, SHOWN_AT_FIRST)
    .map(({ id }) => id)

/** The properties `use` names that the database no longer has, or of another type now. */
export const goneOf = (
  properties: ReadonlyArray<PropertyInfo>,
  use: FollowUse,
): ReadonlyArray<Use> =>
  USES.filter(
    (one) =>
      use[one] !== null &&
      !properties.some(({ id, type }) => id === use[one] && type === USE_TYPES[one]),
  )
