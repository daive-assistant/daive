import { allSteps, type WorkflowDocument } from "./document.ts"

/**
 * What the bench and its page share: the name of a draft's unlisted action, how many items of each
 * `each` a try runs, and the key of a step in a try's journal.
 */

/** A draft is the unlisted action `workflow:draft-<id>`; no workflow of mine is named so. */
export const DRAFT_PREFIX = "draft-"

export const draftActionName = (id: string): string => `${DRAFT_PREFIX}${id}`

/** The draft an action's name is about; `null` for a workflow of the project. */
export const draftOfName = (name: string): string | null =>
  name.startsWith(DRAFT_PREFIX) ? name.slice(DRAFT_PREFIX.length) : null

/** How many items of each `each` a try of the bench runs, unless I ask for the others. */
export const BENCH_ITEMS = 1

/**
 * The key of the step `id` in a try's journal: under an `each`, its first item's (`[0]`), under a
 * `repeat`, its first turn's (`[1]`), what a try of the bench runs first. `null`: no such step.
 */
export const keyOfStep = (document: WorkflowDocument, id: string): string | null => {
  const placed = allSteps(document.steps).find(({ step }) => step.id === id)
  if (placed === undefined) return null
  const prefix = placed.within
    .map((block) =>
      block.kind === "each" ? `${block.id}[0].` : block.kind === "repeat" ? `${block.id}[1].` : "",
    )
    .join("")
  return `${prefix}${id}`
}
