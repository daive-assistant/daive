import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { StatusBadge } from "@daive/sdk/ui"
import { RunStatusBadge } from "@daive/sdk/web"
import {
  CircleCheck,
  CircleSlash,
  Repeat2,
  SkipForward,
  TimerReset,
  TriangleAlert,
} from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import type { AgendaRow as Row, Usual } from "../model/agenda.ts"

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
const Outcome = ({ row, now }: { readonly row: Row; readonly now: number }) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  switch (row._tag) {
    case "Ran": {
      const run = row.run
      const late = row.firing.due?.lateMinutes ?? 0
      return (
        <span className="flex min-w-0 flex-wrap items-center gap-2">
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
          label={t("agenda.missed", { n: row.count, until: f.time(row.until) })}
        />
      )
    case "Next":
      return (
        <span className="flex min-w-0 flex-wrap items-center gap-2">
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
 * One line of the agenda: its time (or `↻` for a frequent schedule held on one line), its
 * schedule's label, how it went or when it comes. A button: it opens its run when there is one,
 * else its schedule. `dimmed`: another schedule is open, this line stays only for its time.
 */
export const AgendaRow = ({
  row,
  now,
  selected,
  dimmed,
  onOpen,
}: {
  readonly row: Row
  readonly now: number
  readonly selected: boolean
  readonly dimmed: boolean
  readonly onOpen: (row: Row) => void
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const folded = row._tag === "RanMany"
  return (
    <li>
      <button
        type="button"
        data-agenda-row={rowKeyOf(row)}
        aria-current={selected ? "true" : undefined}
        onClick={() => onOpen(row)}
        className={`flex w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-left text-small hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus ${
          selected ? "bg-selected" : ""
        } ${dimmed ? "opacity-50" : ""}`}
      >
        <span className="w-12 shrink-0 font-mono text-secondary">
          {folded ? (
            <Repeat2 aria-label={t("agenda.often")} className="size-3.5" />
          ) : (
            f.time(row.at)
          )}
        </span>
        <span className="w-40 shrink-0 truncate font-medium text-primary">{row.label}</span>
        <span className="min-w-0 flex-1">
          <Outcome row={row} now={now} />
        </span>
      </button>
    </li>
  )
}
