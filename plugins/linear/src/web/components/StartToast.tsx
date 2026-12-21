import { TextView } from "@daive/sdk/i18n/react"
import { toast } from "@daive/sdk/ui"
import { useLaunch } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect } from "react"
import { LinearMessages as M } from "../../messages.ts"
import { ISSUE_KIND, type Issue } from "../../shared/index.ts"
import { issueAtom, type PendingStart, pendingStartsAtom } from "../data/linear.ts"
import { startChangeOf } from "../model/changes.ts"
import { useIssueWrites } from "./useIssueWrites.tsx"

/**
 * `Start` on an issue, and the toast right after it: once the run it launched is seen, an issue
 * Linear still says is not started offers `Move to In Progress` (its team's start state, and me
 * when nobody has it), sent through the one door of my writes, as my gesture. Nothing moves alone.
 */

/** The core's action that `Start` is on an issue. */
const START = { kind: "session", name: "isolated" } as const

/** How long a `Start` waits for its run (the dialog left open), then is forgotten. */
const WAITS_MS = 15 * 60_000

/** How long the toast offers the move. */
const OFFERED_MS = 20_000

/** Server and page read one clock, give or take: a run made a moment before the click is still it. */
const SLACK_MS = 2_000

/** Opens the launch dialog of `Start` on `issue`, maybe in `workspace`, and waits for its run. */
export const useStart = () => {
  const launch = useLaunch()
  const setPending = useAtomSet(pendingStartsAtom)
  return useCallback(
    (issue: Pick<Issue, "id" | "key">, workspace?: string) => {
      const at = Date.now()
      setPending((all) => [...all.filter((one) => one.key !== issue.key), { key: issue.key, at }])
      launch({
        targets: [{ kind: ISSUE_KIND, id: issue.id }],
        subject: START,
        ...(workspace === undefined ? {} : { prefill: { workspace } }),
      })
    },
    [launch, setPending],
  )
}

/**
 * `Start` on the checked issues: the launch dialog in batch mode, one run per issue under one
 * `group`, each planned for itself (its branch, its folder). The runs the queue holds show in
 * `Up next` with their reason. With one issue it is the plain `Start`, and its toast.
 */
export const useStartMany = () => {
  const launch = useLaunch()
  const start = useStart()
  return useCallback(
    (issues: ReadonlyArray<Pick<Issue, "id" | "key">>) => {
      const [only, ...rest] = issues
      if (only === undefined) return
      if (rest.length === 0) {
        start(only)
        return
      }
      launch({
        targets: issues.map((issue) => ({ kind: ISSUE_KIND, id: issue.id })),
        subject: START,
        batch: true,
      })
    },
    [launch, start],
  )
}

/** One `Start` waiting for its run: the toast once it is seen, if Linear is behind. */
const Waiting = ({ start }: { readonly start: PendingStart }) => {
  const result = useAtomValue(issueAtom(start.key))
  const setPending = useAtomSet(pendingStartsAtom)
  const { apply, ready } = useIssueWrites()
  const me = ready?.me?.id ?? null

  useEffect(() => {
    const timer = setTimeout(
      () => setPending((all) => all.filter((one) => one !== start)),
      WAITS_MS,
    )
    return () => clearTimeout(timer)
  }, [start, setPending])

  useEffect(() => {
    if (!AsyncResult.isSuccess(result)) return
    const detail = result.value
    if (detail.lastRunAt === null || detail.lastRunAt < start.at - SLACK_MS) return
    setPending((all) => all.filter((one) => one !== start))
    const move = detail.start
    if (move === null) return
    const issue = detail.item.issue
    toast({
      key: `linear-start-${issue.id}`,
      tone: "waiting",
      durationMs: OFFERED_MS,
      title: (
        <TextView text={M.text("start.stillBefore", { key: issue.key, state: issue.state.name })} />
      ),
      action: {
        label: <TextView text={M.text("start.move", { state: move.to.name })} />,
        onClick: () =>
          apply([issue], [startChangeOf(issue, move, me)], () =>
            M.text("start.moved", { key: issue.key, state: move.to.name }),
          ),
      },
    })
  }, [result, start, setPending, apply, me])

  return null
}

/** Mounted once by the shell: each `Start` I made waits here for its run, whichever page is shown. */
export const StartWatch = () => {
  const pending = useAtomValue(pendingStartsAtom)
  return (
    <>
      {pending.map((start) => (
        <Waiting key={`${start.key}:${start.at}`} start={start} />
      ))}
    </>
  )
}
