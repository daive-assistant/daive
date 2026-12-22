import type { RunSummary } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Chip, List, ListSkeleton, Row } from "@daive/sdk/ui"
import { hrefOf, loadableOf, RunStatusBadge } from "@daive/sdk/web"
import type { AsyncResult } from "effect/reactivity"
import { FlaskConical } from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import { clockOf } from "./time.ts"
import type { ScheduleWorld } from "./world.ts"

/** The last runs of the schedule's rule: when, how it went, how long, why it failed. */
export const History = ({
  runs,
  world,
}: {
  readonly runs: AsyncResult.AsyncResult<ReadonlyArray<RunSummary>, unknown>
  readonly world: ScheduleWorld
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const state = loadableOf(runs)
  if (state._tag === "Loading") return <ListSkeleton rows={2} />
  if (state._tag === "Failed") {
    return (
      <p role="alert" className="text-body text-danger">
        {t("pane.runsError")}
      </p>
    )
  }
  if (state.value.length === 0) {
    return <p className="text-body text-secondary">{t("pane.noRuns")}</p>
  }
  return (
    <List
      aria-label={t("pane.lastRuns")}
      items={state.value}
      getKey={(run) => run.id}
      renderRow={(run) => {
        const at = run.startedAt ?? run.createdAt
        return (
          <Row
            href={hrefOf(`/runs/${run.id}`)}
            density="double"
            title={`${f.date(at)}, ${clockOf(at, world)}`}
            badges={
              <>
                <RunStatusBadge status={run.status} forMe={run.waitingForMe} paused={run.paused} />
                {run.shadow === true ? (
                  <Chip icon={FlaskConical} tone="info">
                    {t("pane.dryRun")}
                  </Chip>
                ) : null}
              </>
            }
            meta={[
              f.relativeTime(at, world.now),
              run.startedAt === null || run.endedAt === null
                ? null
                : f.duration(run.endedAt - run.startedAt),
              run.error === null ? null : (
                <span className="text-danger">
                  <TextView text={run.error} />
                </span>
              ),
            ]}
          />
        )
      }}
    />
  )
}
