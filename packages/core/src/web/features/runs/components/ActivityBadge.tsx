import type { TargetRef } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { ActivityBadgeView } from "@daive/sdk/ui"
import { navigate } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { activityKey, targetActivityAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { runRoute } from "../model/runsModel.ts"

/**
 * `Host.ActivityBadge`: what Daive does on a target now, "Running" or "Waiting for me" in words,
 * from the two shared subscriptions of runs; nothing when nothing runs. A click opens the latest
 * run behind it.
 */
export const ActivityBadge = ({ target }: { readonly target: TargetRef }) => {
  const t = useT(RunsWebMessages)
  const activity = useAtomValue(targetActivityAtom(activityKey(target)))
  if (activity === undefined) return null
  const [latest] = activity.runs
  return (
    <ActivityBadgeView
      tone={activity.activity === "waiting" ? "waiting" : "working"}
      label={t(activity.activity === "waiting" ? "activityWaiting" : "activityRunning")}
      onClick={latest === undefined ? undefined : () => navigate(runRoute(latest))}
    />
  )
}
