import { allSteps, type WorkflowDocument } from "../../shared/document.ts"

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
