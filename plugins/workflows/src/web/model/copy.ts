import { isRunUnderWay, type RunStatus } from "@daive/sdk/contracts"
import { AsyncResult } from "effect/reactivity"

/**
 * Whether a run has written the copy of its workflow: it does as it begins, before its first step,
 * so a run under way without a step has none yet. Once it stopped, or when its steps cannot be
 * read, only asking tells. `status` is `null` while the run is not read.
 */
export const copyIsKept = (
  status: RunStatus | null,
  steps: AsyncResult.AsyncResult<ReadonlyMap<string, unknown>, unknown>,
): boolean => {
  if (AsyncResult.isSuccess(steps) && steps.value.size > 0) return true
  return status === null ? false : AsyncResult.isFailure(steps) || !isRunUnderWay(status)
}
