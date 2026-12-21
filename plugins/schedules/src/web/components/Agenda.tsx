import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { ScheduleMessages } from "../../messages.ts"
import { type AgendaDay, isPast, type AgendaRow as Row } from "../model/agenda.ts"
import { AgendaRow, rowKeyOf } from "./AgendaRow.tsx"

/** The line « now »: a separator named for screen readers « Now, 14:32 ». */
const NowLine = ({ now }: { readonly now: number }) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const time = f.time(now)
  return (
    <li className="flex items-center gap-2 px-2 py-1 text-small text-accent">
      <hr
        aria-label={t("agenda.nowLabel", { time })}
        className="m-0 flex-1 border-0 border-t border-dashed border-current"
      />
      <span aria-hidden>{t("agenda.now", { time })}</span>
      <span aria-hidden className="h-px flex-1 border-t border-dashed border-current" />
    </li>
  )
}

/** A grey band of today: Daive was not running from `from` to `to`. */
interface Band {
  readonly _tag: "Band"
  readonly from: number
  readonly to: number
}

/** « ░ 00:00 to 08:41  Daive was not running »: not a line the keyboard walks. */
const BandLine = ({ band }: { readonly band: Band }) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  return (
    <li className="flex items-center gap-3 rounded-md bg-sunken px-2 py-1 text-small text-secondary">
      <span className="w-12 shrink-0 font-mono" aria-hidden>
        ░
      </span>
      <span className="w-40 shrink-0 truncate">
        {t("agenda.notRunningSpan", { from: f.time(band.from), to: f.time(band.to) })}
      </span>
      <span className="min-w-0 flex-1">{t("agenda.notRunning")}</span>
    </li>
  )
}

/**
 * The lines of a day in order, today's grey bands among them by time, and today's « now » line
 * before the first one to come.
 */
const rowsWithNow = (day: AgendaDay): ReadonlyArray<Row | Band | "now"> => {
  if (!day.today) return day.rows
  const at = day.rows.findIndex((row) => !isPast(row))
  const cut = at === -1 ? day.rows.length : at
  const past: Array<Row | Band> = [
    ...day.rows.slice(0, cut),
    ...day.bands.map((band): Band => ({ _tag: "Band", ...band })),
  ]
  past.sort((a, b) => ("from" in a ? a.from : a.at) - ("from" in b ? b.from : b.at))
  return [...past, "now", ...day.rows.slice(cut)]
}

/**
 * The agenda (screen 1): the days from this morning on, today's « now » line between what
 * happened and what comes, at most 20 lines a day and how many more. A day with nothing to come
 * is left out, today apart. Today's hours when Daive was not running are grey bands. With a schedule open (`focus`), only its lines stay clear.
 */
export const Agenda = ({
  days,
  now,
  focus,
  selected,
  onOpen,
  onMore,
}: {
  readonly days: ReadonlyArray<AgendaDay>
  readonly now: number
  /** The schedule open in the pane: the others' lines are dimmed. */
  readonly focus: string | null
  /** The key of the line the keyboard is on (`rowKeyOf`). */
  readonly selected: string | null
  readonly onOpen: (row: Row) => void
  /** Show seven more days; absent: no more to show. */
  readonly onMore?: (() => void) | undefined
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const titleOf = (day: AgendaDay, index: number) => {
    const date = f.longDate(day.start)
    if (day.today) return t("agenda.today", { date })
    if (index === 1) return t("agenda.tomorrow", { date })
    return date
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {days.map((day, index) =>
        !day.today && day.rows.length === 0 ? null : (
          <section key={day.start} aria-label={titleOf(day, index)} className="flex flex-col gap-1">
            <h3 className="px-2 text-small font-semibold text-primary">{titleOf(day, index)}</h3>
            <ul className="flex flex-col">
              {rowsWithNow(day).map((row) =>
                row === "now" ? (
                  <NowLine key="now" now={now} />
                ) : row._tag === "Band" ? (
                  <BandLine key={`band:${row.from}`} band={row} />
                ) : (
                  <AgendaRow
                    key={rowKeyOf(row)}
                    row={row}
                    now={now}
                    selected={selected === rowKeyOf(row)}
                    dimmed={focus !== null && row.name !== focus}
                    onOpen={onOpen}
                  />
                ),
              )}
            </ul>
            {day.more === 0 ? null : (
              <p className="px-2 text-small text-secondary">{t("agenda.more", { n: day.more })}</p>
            )}
          </section>
        ),
      )}
      {onMore === undefined ? null : (
        <div>
          <Button size="sm" variant="ghost" onClick={onMore}>
            {t("agenda.nextWeek")}
          </Button>
        </div>
      )}
    </div>
  )
}

/** The lines the keyboard walks, in the order the agenda shows them. */
export const agendaRowsOf = (days: ReadonlyArray<AgendaDay>): ReadonlyArray<Row> =>
  days.flatMap((day) => day.rows)
