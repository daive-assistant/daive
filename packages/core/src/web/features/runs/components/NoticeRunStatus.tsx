import { decodeSegment, RunStatusIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { runsAtom } from "../data/runs.ts"
import { runOfHref } from "../model/runsModel.ts"

/**
 * The icon of a notice about a run (it leads to `/runs/<id>`): the run's status as it is now, its
 * word for a screen reader; `fallback` (the notice's level) when it is about no run the list
 * holds.
 */
export const NoticeRunStatus = ({
  href,
  fallback,
}: {
  readonly href: string | null | undefined
  readonly fallback: ReactNode
}) => {
  const runs = useAtomValue(runsAtom)
  const segment = runOfHref(href)
  const id = segment === null ? null : decodeSegment(segment)
  const run =
    id !== null && AsyncResult.isSuccess(runs) ? runs.value.find((one) => one.id === id) : undefined
  return run === undefined ? (
    fallback
  ) : (
    <RunStatusIcon status={run.status} abandoning={run.abandoning} forMe={run.waitingForMe} />
  )
}
