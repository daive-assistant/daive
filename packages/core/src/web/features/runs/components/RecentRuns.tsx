import { useT } from "@daive/sdk/i18n/react"
import { List, ListSkeleton, Section } from "@daive/sdk/ui"
import { hrefOf, navigate } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { runsAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { queryOf, recentRunsOf, runRoute } from "../model/runsModel.ts"
import { RunRow } from "./RunRow.tsx"
import { useNow } from "./useNow.ts"

/** How many a list page shows under its own list. */
const RECENT = 5

/**
 * `Host.RecentRuns`: "Recent runs" under a list page (the agents'), the last runs of one action
 * kind as the runs list shows them, and "See all" to that list filtered. Nothing until one ran,
 * nor when the runs cannot be read: the page around it is not about runs.
 */
export const RecentRuns = ({ kind }: { readonly kind: string }) => {
  const t = useT(RunsWebMessages)
  const runs = useAtomValue(runsAtom)
  const recent = AsyncResult.isSuccess(runs) ? recentRunsOf(runs.value, kind, RECENT) : []
  const now = useNow(recent.some((run) => run.status === "running" || run.status === "preparing"))
  if (AsyncResult.isInitial(runs)) return <ListSkeleton rows={2} />
  if (recent.length === 0) return null
  return (
    <Section title={t("recent")} seeAll={hrefOf(`/runs${queryOf({ tab: "all", kind })}`)}>
      <List
        aria-label={t("recent")}
        variant="card"
        items={recent}
        getKey={(run) => run.id}
        onOpen={(run) => navigate(runRoute(run.id))}
        renderRow={(run) => <RunRow run={run} now={now} showKind={false} />}
      />
    </Section>
  )
}
