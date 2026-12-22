import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { StatusBadge } from "@daive/sdk/ui"
import { Link, RunStatusBadge } from "@daive/sdk/web"
import {
  CircleCheck,
  CircleSlash,
  Repeat2,
  SkipForward,
  TimerReset,
  TriangleAlert,
} from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import { scheduleRoute } from "../../shared/routes.ts"
import type { AgendaRow as Row, Usual } from "../model/agenda.ts"
import { ActionTile } from "./ActionTile.tsx"
import { clockOf } from "./time.ts"
import type { ScheduleWorld } from "./world.ts"

/** The column of the times: every line of every day starts its name at the same place. */
export const AGENDA_TIME =
  "w-10 shrink-0 whitespace-nowrap text-right text-small tabular-nums text-secondary"

/** The key of a line of the agenda, stable while it stays. */
export const rowKeyOf = (row: Row): string => `${row._tag}:${row.name}:${row.at}`

/** « ⚠ Daive usually off », and why: on how many of the last days it was not running then. */
const UsuallyOff = ({ usual }: { readonly usual: Usual }) => {
  const t = useT(ScheduleMessages)
  const words = { time: usual.time, off: usual.of - usual.on, of: usual.of }
  const why = usual.weekend
    ? t("agenda.usuallyOffWeekend", words)
    : t("agenda.usuallyOffWeekdays", words)
  return (
    <span title={why} className="inline-flex items-center gap-1">
      <StatusBadge tone="warning" icon={TriangleAlert} label={t("agenda.usuallyOff")} />
      <span className="sr-only">{why}</span>
    </span>
  )
}

/** What a line says after its label: how it went, or when it comes. */
const Outcome = ({ row, world }: { readonly row: Row; readonly world: ScheduleWorld }) => {
  const { now } = world
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  switch (row._tag) {
    case "Ran": {
      const run = row.run
      const late = row.firing.due?.lateMinutes ?? 0
      return (
        <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {run === null ? null : (
            <RunStatusBadge status={run.status} forMe={run.waitingForMe} paused={run.paused} />
          )}
          {late > 0 ? (
            <StatusBadge
              tone="warning"
              icon={TimerReset}
              label={t("agenda.late", { minutes: late })}
            />
          ) : null}
          {run !== null && run.startedAt !== null && run.endedAt !== null ? (
            <span className="text-secondary">{f.duration(run.endedAt - run.startedAt)}</span>
          ) : null}
        </span>
      )
    }
    case "RanMany":
      return (
        <StatusBadge
          tone={row.failed > 0 ? "danger" : "success"}
          icon={CircleCheck}
          label={t("agenda.ranMany", { n: row.count, failed: row.failed })}
        />
      )
    case "Skipped":
      return (
        <StatusBadge
          tone="neutral"
          icon={SkipForward}
          label={t("agenda.skipped", {
            n: row.count,
            why: row.note === null ? "" : text(row.note),
          })}
        />
      )
    case "Missed":
      return (
        <StatusBadge
          tone="warning"
          icon={CircleSlash}
          label={t("agenda.missed", { n: row.count, until: clockOf(row.until, world) })}
        />
      )
    case "Next":
      return (
        <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <span className="text-secondary">{f.distance(row.at, now)}</span>
          {row.usuallyOff === undefined ? null : <UsuallyOff usual={row.usuallyOff} />}
        </span>
      )
    case "NextMany":
      return (
        <span className="text-secondary">
          {t("agenda.nextMany", { distance: f.distance(row.at, now), n: row.count })}
        </span>
      )
  }
}

/**
 * One line of the agenda: its time (or a mark for a frequent schedule held on one line), what it
 * runs, its schedule's name, then how it went or when it comes. A link: to its run when there is
 * one, else to its schedule.
 */
export const AgendaRow = ({
  row,
  action,
  world,
}: {
  readonly row: Row
  /** The action of its schedule, for its tile; `null` when unknown. */
  readonly action: string | null
  readonly world: ScheduleWorld
}) => {
  const t = useT(ScheduleMessages)
  const to =
    row._tag === "Ran" && row.run !== null ? `/runs/${row.run.id}` : scheduleRoute(row.name)
  return (
    <li>
      <Link
        to={to}
        className="flex min-w-0 items-center gap-4 px-4 py-2.5 transition-colors hover:bg-hover/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <span className={AGENDA_TIME}>
          {row._tag === "RanMany" ? (
            <Repeat2 aria-label={t("agenda.often")} className="ml-auto size-4" />
          ) : (
            clockOf(row.at, world)
          )}
        </span>
        <ActionTile action={action} world={world} size={28} />
        <span className="min-w-0 flex-1 truncate text-body font-medium text-primary">
          {row.label}
        </span>
        <span className="flex min-w-0 shrink justify-end text-small">
          <Outcome row={row} world={world} />
        </span>
      </Link>
    </li>
  )
}
