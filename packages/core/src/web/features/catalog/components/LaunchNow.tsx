import { usePath } from "@daive/sdk/web"
import { useEffect, useRef, useState } from "react"
import { askForLaunch, type PendingLaunch } from "../data/launchStore.ts"
import { useReadyLaunch } from "./useReadyLaunch.ts"

/**
 * One `Host.launchNow` under way: once its plan is settled, it launches when nothing is missing;
 * otherwise the dialog asks me, or nothing is launched when the page does not want it (`ask`). It
 * draws nothing. A page I left meanwhile launches nothing.
 */
export const LaunchNow = ({ pending }: { readonly pending: PendingLaunch }) => {
  const { settled, ready, start } = useReadyLaunch(pending.input)
  const path = usePath()
  const [from] = useState(path)
  // One launch, however often its plan changes while it is on its way.
  const gone = useRef(false)
  useEffect(() => {
    if (gone.current) return
    if (path !== from) {
      gone.current = true
      pending.done({ _tag: "NotLaunched" })
      return
    }
    if (!settled) return
    gone.current = true
    if (ready) {
      void start().then((outcome) =>
        pending.done(
          outcome._tag === "Launched" ? { _tag: "Launched", run: outcome.run.id } : outcome,
        ),
      )
    } else if (pending.ask) askForLaunch(pending)
    else pending.done({ _tag: "NotLaunched" })
  }, [settled, ready, path, from, start, pending])
  return null
}
