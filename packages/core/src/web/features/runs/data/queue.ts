import type { QueueView, Run } from "@daive/sdk/contracts"
import { serverNow } from "@daive/sdk/ui"
import { DaiveClient, runAtom, watchAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useMemo, useState } from "react"
import { type QueueSections, sectionsOf } from "../model/queueModel.ts"

/**
 * The queue's facts (`WatchQueue`), followed again once the connection is back: the page, the
 * pill and the launch dialog call `admit` and `forecast` on them, as the server does.
 */
export const queueAtom = watchAtom(DaiveClient, "WatchQueue", undefined).pipe(Atom.keepAlive)

/** The queue, once read; `null` before. */
export const queueViewAtom = Atom.make((get): QueueView | null => {
  const result = get(queueAtom)
  return AsyncResult.isSuccess(result) ? result.value : null
})

/** Moves queued roots of Up next where I put them. */
export const moveRunsAtom = DaiveClient.mutation("MoveRuns")

/**
 * The queued runs I removed and may still bring back (`Undo`): hidden from the queue until they are
 * stopped, or back once I undo.
 */
export const removingAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive)

/** My go-ahead to queued runs, each on the plan the page showed (`seen`). */
export const approveRunsAtom = DaiveClient.mutation("ApproveRuns")
/** In its turn (Retry), not before an hour, or now. */
export const setRunStartAtom = DaiveClient.mutation("SetRunStart")
/** A batch of mine: one run per target, one group (the launch dialog's batch mode). */
export const launchManyAtom = DaiveClient.mutation("LaunchMany")

/**
 * What each of `ids` (joined by `,`) was planned on (`Run.request.seen`), as its page reads it:
 * what Approve sends, so that another plan is never what I approve. `null` until each is read.
 */
export const seenOfAtom = Atom.family((ids: string) =>
  Atom.make((get): ReadonlyMap<string, string> | null => {
    const seen = new Map<string, string>()
    for (const id of ids === "" ? [] : ids.split(",")) {
      const run = get(runAtom(id))
      if (!AsyncResult.isSuccess(run)) return null
      seen.set(id, run.value.request.seen)
    }
    return seen
  }),
)

const noRunAtom: Atom.Atom<AsyncResult.AsyncResult<Run, unknown>> = Atom.make(
  AsyncResult.initial<Run, unknown>(),
)

/** The run `id` as its page reads it (`runAtom`); nothing is read for `null`. */
export const runOrNoneAtom = (
  id: string | null,
): Atom.Atom<AsyncResult.AsyncResult<Run, unknown>> => (id === null ? noRunAtom : runAtom(id))

/** The time, on the server's clock, moved every minute: what the forecast is played at. */
export const useMinute = (): number => {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    const timer = setInterval(() => setNow(serverNow()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/**
 * The queue's sections of `view`, played again when it changes and every minute: the forecast runs
 * only where they are shown.
 */
export const useQueueSections = (view: QueueView | null): QueueSections | null => {
  const now = useMinute()
  // Played again when the view changes, at the time it changed.
  return useMemo(
    () => (view === null ? null : sectionsOf(view, Math.max(now, serverNow()))),
    [view, now],
  )
}

/**
 * What waits in Up next, for a page that sums it up: how many, and around when they are done
 * (`null` when some has no time); `null` when Up next is empty, or until the queue is read.
 */
export const useUpNext = (): { readonly count: number; readonly doneAt: number | null } | null => {
  const sections = useQueueSections(useAtomValue(queueViewAtom))
  return sections === null || sections.upNext.length === 0
    ? null
    : { count: sections.upNext.length, doneAt: sections.doneAt }
}
