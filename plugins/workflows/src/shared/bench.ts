/**
 * What the bench and its page share: the name of a draft's unlisted action, and how many items of
 * each `each` a try runs.
 */

/** A draft is the unlisted action `workflow:draft-<id>`; no workflow of mine is named so. */
export const DRAFT_PREFIX = "draft-"

export const draftActionName = (id: string): string => `${DRAFT_PREFIX}${id}`

/** The draft an action's name is about; `null` for a workflow of the project. */
export const draftOfName = (name: string): string | null =>
  name.startsWith(DRAFT_PREFIX) ? name.slice(DRAFT_PREFIX.length) : null

/** How many items of each `each` a try of the bench runs, unless I ask for the others. */
export const BENCH_ITEMS = 1
