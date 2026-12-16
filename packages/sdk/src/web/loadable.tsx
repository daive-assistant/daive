import { type Cause, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { TextView } from "../i18n/react.tsx"
import { Loadable } from "../ui/index.ts"
import { causeTextOf } from "./client.ts"

/** Why it failed, as `failureTextOf` says it, rendered. */
const describeCause = (cause: unknown): ReactNode => (
  <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />
)

/**
 * An `AsyncResult` as the `Loadable` that `AsyncContent` of `@daive/sdk/ui` renders: nothing yet
 * is loading; a value being read again is `refreshing`; a failure keeps the last good value, with
 * the time it was read, under an error banner. `describe` receives the `Cause`; without it, the
 * cause's `Text` (a `Refused`'s message) is shown.
 */
export const loadableOf = <A,>(
  result: AsyncResult.AsyncResult<A, unknown>,
  describe: (cause: unknown) => ReactNode = describeCause,
): Loadable<A> => {
  if (AsyncResult.isInitial(result)) return Loadable.loading
  if (AsyncResult.isSuccess(result)) return Loadable.ready(result.value, result.waiting)
  const previous = Option.getOrUndefined(result.previousSuccess)
  return Loadable.failed(
    describe(result.cause),
    previous === undefined ? undefined : { value: previous.value, at: previous.timestamp },
  )
}
