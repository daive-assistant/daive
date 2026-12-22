import { type RunSummary, whenText } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Dot, IconButton, Menu } from "@daive/sdk/ui"
import { hrefOf, RunStatusBadge } from "@daive/sdk/web"
import { ArrowRight, MoreHorizontal, Play, SquarePen } from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import { editRoute, scheduleRoute } from "../../shared/routes.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { labelOf } from "../model/label.ts"
import { nextTimesOf } from "../model/state.ts"
import { ActionTile } from "./ActionTile.tsx"
import { StateBadge } from "./StateBadge.tsx"
import { useScheduleActions } from "./useScheduleActions.tsx"
import type { ScheduleWorld } from "./world.ts"

/** How its last run went, on one line: when, its status, why it failed. */
const LastRun = ({ run, now }: { readonly run: RunSummary; readonly now: number }) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  return (
    <>
      <span className="shrink-0">{t("row.lastRun")}</span>
      <RunStatusBadge status={run.status} forMe={run.waitingForMe} paused={run.paused} />
      {run.shadow === true ? <span className="shrink-0">{t("row.dryRun")}</span> : null}
      <span className="shrink-0">{f.relativeTime(run.startedAt ?? run.createdAt, now)}</span>
      {run.error === null ? null : (
        <span className="min-w-0 truncate text-danger">
          <TextView text={run.error} />
        </span>
      )}
    </>
  )
}

/**
 * One schedule of the list: what it runs in its tile, its name and where it stands, its moment and
 * what it runs, its last run; then on here or not, run now, edit, and the rest in its menu. The
 * row opens its page.
 */
export const ScheduleRow = ({
  entry,
  world,
  lastRun,
}: {
  readonly entry: ScheduleEntry
  readonly world: ScheduleWorld
  /** `undefined` while the runs are read, or when it never ran. */
  readonly lastRun: RunSummary | undefined
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  const actions = useScheduleActions(entry, world)
  const { document } = entry
  const label = labelOf(entry)
  const state = world.stateOf(entry)
  const launchable = document === null ? null : world.launchableOf(document.action)
  const [next] = nextTimesOf(entry, state, world.now, world.zone, 1)
  return (
    <div className="relative flex min-w-0 items-center gap-4 px-4 py-3.5">
      <ActionTile action={document?.action ?? null} world={world} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <a
            href={hrefOf(scheduleRoute(entry.name))}
            data-row-link=""
            tabIndex={-1}
            className="min-w-0 truncate text-body font-medium text-primary outline-hidden after:absolute after:inset-0 after:content-['']"
          >
            {label}
          </a>
          <StateBadge state={state} />
        </div>
        <p className="flex min-w-0 items-center gap-1.5 text-small text-secondary">
          {document === null ? (
            <span className="truncate font-mono">{`schedules/${entry.name}.json`}</span>
          ) : (
            <>
              <span className="truncate">
                <TextView text={whenText(document.when)} />
              </span>
              <ArrowRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              <span className="min-w-0 truncate">
                {launchable == null ? document.action : text(launchable.label)}
              </span>
              {next === undefined ? null : (
                <>
                  <Dot />
                  <span className="shrink-0" title={f.dateTime(next)}>
                    {t("row.next", { distance: f.distance(next, world.now) })}
                  </span>
                </>
              )}
            </>
          )}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-small text-tertiary">
          {lastRun === undefined ? t("row.never") : <LastRun run={lastRun} now={world.now} />}
        </p>
      </div>
      <div className="relative z-[1] flex shrink-0 items-center gap-1">
        <span className="mr-2 flex">{actions.onHere}</span>
        <IconButton
          icon={Play}
          label={t("row.runNow", { label })}
          disabled={actions.runNow === null}
          onClick={() => actions.runNow?.()}
        />
        <IconButton
          icon={SquarePen}
          label={t("row.edit", { label })}
          {...(document === null ? { disabled: true } : { href: hrefOf(editRoute(entry.name)) })}
        />
        <Menu
          aria-label={t("row.more", { label })}
          align="end"
          items={actions.menu}
          trigger={
            <IconButton icon={MoreHorizontal} label={t("row.more", { label })} data-actions="" />
          }
        />
      </div>
      {actions.dialogs}
    </div>
  )
}
