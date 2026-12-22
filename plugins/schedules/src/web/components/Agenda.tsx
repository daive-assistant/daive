import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { PowerOff } from "lucide-react"
import { useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { agendaRunsAtom, firingsAtom, presenceAtom } from "../data/atoms.ts"
import {
  AGENDA_DAYS,
  type AgendaDay,
  type AgendaSchedule,
  agendaOf,
  isPast,
  midnightOf,
  type AgendaRow as Row,
} from "../model/agenda.ts"
import { labelOf } from "../model/label.ts"
import { ringsFrom } from "../model/state.ts"
import { AGENDA_TIME, AgendaRow, rowKeyOf } from "./AgendaRow.tsx"
import { clockOf } from "./time.ts"
import type { ScheduleWorld } from "./world.ts"

/** The line « now », between what happened today and what comes. */
const NowLine = ({ world }: { readonly world: ScheduleWorld }) => {
  const t = useT(ScheduleMessages)
  const time = clockOf(world.now, world)
  return (
    <li className="flex items-center gap-4 px-4 py-1">
      <span aria-hidden className={`${AGENDA_TIME} font-medium text-accent!`}>
        {time}
      </span>
      <hr
        aria-label={t("agenda.nowLabel", { time })}
        className="m-0 h-0.5 flex-1 rounded-full border-0 bg-accent"
      />
    </li>
  )
}

/** Hours of today when Daive was not running: nothing could start then. */
interface Band {
  readonly _tag: "Band"
  readonly from: number
  readonly to: number
}

const BandLine = ({ band, world }: { readonly band: Band; readonly world: ScheduleWorld }) => {
  const t = useT(ScheduleMessages)
  return (
    <li className="flex items-center gap-4 bg-sunken px-4 py-2 text-small text-secondary">
      <span className={AGENDA_TIME}>{clockOf(band.from, world)}</span>
      <span className="flex w-7 shrink-0 justify-center">
        <PowerOff aria-hidden className="size-3.5 text-tertiary" />
      </span>
      <span className="min-w-0 flex-1">
        {t("agenda.notRunning", { until: clockOf(band.to, world) })}
      </span>
    </li>
  )
}

/**
 * The lines of a day in order, today's hours without Daive among them by time, and today's « now »
 * line before the first one to come.
 */
const linesOf = (day: AgendaDay): ReadonlyArray<Row | Band | "now"> => {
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

/** A schedule as the agenda reads it; `null` when it has no moment to show. */
const agendaScheduleOf = (entry: ScheduleEntry, world: ScheduleWorld): AgendaSchedule | null =>
  entry.document === null
    ? null
    : {
        name: entry.name,
        label: labelOf(entry),
        when: entry.document.when,
        from: ringsFrom(entry, world.stateOf(entry)),
      }

/**
 * The agenda: a card a day from this morning on, what ran, what was skipped or missed and what
 * comes, at most 20 lines a day and how many more. A day with nothing is left out, today apart.
 */
export const Agenda = ({
  entries,
  world,
}: {
  readonly entries: ReadonlyArray<ScheduleEntry>
  readonly world: ScheduleWorld
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const [count, setCount] = useState(AGENDA_DAYS)
  const firings = useAtomValue(firingsAtom(midnightOf(world.now, world.zone)))
  const runs = useAtomValue(agendaRunsAtom)
  const presence = useAtomValue(presenceAtom)
  const days = agendaOf({
    schedules: entries.flatMap((entry) => agendaScheduleOf(entry, world) ?? []),
    firings: AsyncResult.isSuccess(firings) ? firings.value : [],
    runs: AsyncResult.isSuccess(runs) ? runs.value : [],
    now: world.now,
    zone: world.zone,
    days: count,
    presence: AsyncResult.isSuccess(presence) ? presence.value : null,
  })
  const actions = new Map(entries.map((entry) => [entry.name, entry.document?.action ?? null]))
  const nameOf = (day: AgendaDay, index: number) =>
    day.today ? t("agenda.today") : index === 1 ? t("agenda.tomorrow") : null
  const nothingToCome = days.every((day) => day.rows.every(isPast))
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {AsyncResult.isFailure(firings) || AsyncResult.isFailure(runs) ? (
        <p role="alert" className="text-small text-danger">
          {t("agenda.error")}
        </p>
      ) : null}
      {days.map((day, index) =>
        !day.today && day.rows.length === 0 ? null : (
          <section
            key={day.start}
            aria-labelledby={`day-${day.start}`}
            className="flex min-w-0 flex-col gap-3 @[800px]:grid @[800px]:grid-cols-[11rem_minmax(0,1fr)] @[800px]:gap-x-6"
          >
            <h2 id={`day-${day.start}`} className="flex flex-col @[800px]:pt-2.5">
              {nameOf(day, index) === null ? null : (
                <span className="text-body font-semibold text-primary">{nameOf(day, index)}</span>
              )}
              <span
                className={
                  nameOf(day, index) === null
                    ? "text-body font-semibold text-primary"
                    : "text-small text-secondary"
                }
              >
                {f.longDate(day.start)}
              </span>
            </h2>
            <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
              {linesOf(day).map((row) =>
                row === "now" ? (
                  <NowLine key="now" world={world} />
                ) : row._tag === "Band" ? (
                  <BandLine key={`band:${row.from}`} band={row} world={world} />
                ) : (
                  <AgendaRow
                    key={rowKeyOf(row)}
                    row={row}
                    action={actions.get(row.name) ?? null}
                    world={world}
                  />
                ),
              )}
            </ul>
            {day.more === 0 ? null : (
              <p className="text-small text-secondary @[800px]:col-start-2">
                {t("agenda.more", { n: day.more })}
              </p>
            )}
          </section>
        ),
      )}
      {nothingToCome ? <p className="text-body text-secondary">{t("agenda.empty")}</p> : null}
      <div>
        <Button variant="secondary" size="sm" onClick={() => setCount((now) => now + AGENDA_DAYS)}>
          {t("agenda.nextWeek")}
        </Button>
      </div>
    </div>
  )
}
