import { draftLabelOf, draftOfLabel, isUnderWay, type Session } from "@daive/sdk/contracts"
import { allSteps, type WorkflowDocument } from "../../shared/document.ts"

/**
 * Claude beside the bench, pure: which sessions are the Author's about a draft, the drafts it is
 * in a turn in, and the steps a change of the file flashes.
 */

/** How the server's Author marks its sessions: their origin's plugin and kind. */
const AUTHOR = { plugin: "workflows", kind: "author" } as const

/** Whether `session` is one of the Author's about the draft `draft`. */
export const isAuthorOf = (session: Pick<Session, "origin">, draft: string): boolean =>
  session.origin?.plugin === AUTHOR.plugin &&
  session.origin.kind === AUTHOR.kind &&
  session.origin.label === draftLabelOf(draft)

/** Whether one of the Author's sessions about the draft `draft` is in a turn. */
export const authorWriting = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
  draft: string,
): boolean => sessions.some((one) => isAuthorOf(one, draft) && isUnderWay(one.status))

/** The drafts one of the Author's sessions is in a turn in, by id: the list says so. */
export const draftsBeingWritten = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
): ReadonlySet<string> =>
  new Set(
    sessions.flatMap((one) => {
      if (one.origin?.plugin !== AUTHOR.plugin || one.origin.kind !== AUTHOR.kind) return []
      const draft = draftOfLabel(one.origin.label ?? null)
      return draft !== null && isUnderWay(one.status) ? [draft] : []
    }),
  )

/**
 * The steps of `after` that `before` did not have as they are: new, or changed in any field (a
 * block whose inside changed included). What the bench flashes when the file changed under it.
 */
export const changedSteps = (
  before: WorkflowDocument,
  after: WorkflowDocument,
): ReadonlyArray<string> => {
  const was = new Map(allSteps(before.steps).map(({ step }) => [step.id, JSON.stringify(step)]))
  return allSteps(after.steps)
    .filter(({ step }) => was.get(step.id) !== JSON.stringify(step))
    .map(({ step }) => step.id)
}
