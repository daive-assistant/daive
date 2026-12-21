import type { LatePolicy, When } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { ListSkeleton } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ScheduleMessages } from "../../messages.ts"
import { type Outcome, type Span, wallOf } from "../../shared/replay.ts"
import { presenceAtom } from "../data/atoms.ts"
import {
  type LastWeekDay,
  lastMissOf,
  lastWeekOf,
  type LastWeek as Week,
} from "../model/lastWeek.ts"

/** The drawing: 24 hours on this many units, a day on `ROW` units of height. */
const WIDTH = 240
const ROW = 10

const xOf = (at: number, day: LastWeekDay): number =>
  ((at - day.start) / Math.max(1, day.end - day.start)) * WIDTH

/** The marks of one outcome: `●` on time, `○─◐` due then run later, `✕` missed. */
const Mark = ({
  outcome,
  day,
  y,
}: {
  readonly outcome: Outcome
  readonly day: LastWeekDay
  readonly y: number
}) => {
  const x = xOf(outcome.dueAt, day)
  const mid = y + ROW / 2
  switch (outcome._tag) {
    case "OnTime":
      return <circle cx={x} cy={mid} r={2.5} className="fill-success-dot" />
    case "Late": {
      const ran = xOf(outcome.ranAt, day)
      return (
        <g>
          <line x1={x} x2={ran} y1={mid} y2={mid} className="stroke-warning-dot" strokeWidth={1} />
          <circle
            cx={x}
            cy={mid}
            r={2.2}
            className="fill-surface stroke-warning-dot"
            strokeWidth={1}
          />
          <circle cx={ran} cy={mid} r={2.5} className="fill-warning-dot" />
        </g>
      )
    }
    case "Missed":
      return (
        <g className="stroke-danger-dot" strokeWidth={1.2}>
          <line x1={x - 2} x2={x + 2} y1={mid - 2} y2={mid + 2} />
          <line x1={x - 2} x2={x + 2} y1={mid + 2} y2={mid - 2} />
        </g>
      )
    case "Unknown":
      return null
  }
}

/** The week drawn: a line a day, Daive running or not, and each due time. `aria-hidden`: its text says the same. */
const Drawing = ({ days }: { readonly days: ReadonlyArray<LastWeekDay> }) => (
  <svg
    aria-hidden
    viewBox={`0 0 ${WIDTH} ${days.length * ROW}`}
    className="h-auto w-full max-w-xl"
    preserveAspectRatio="none"
  >
    {days.map((day, index) => {
      const y = index * ROW
      return (
        <g key={day.start}>
          <rect x={0} y={y + 2} width={WIDTH} height={ROW - 4} className="fill-sunken" />
          {day.running.map((span) => (
            <rect
              key={span.from}
              x={xOf(span.from, day)}
              y={y + 2}
              width={Math.max(0.5, xOf(span.to, day) - xOf(span.from, day))}
              height={ROW - 4}
              className="fill-accent-soft"
            />
          ))}
          {day.outcomes.map((outcome) => (
            <Mark key={`${outcome._tag}:${outcome.dueAt}`} outcome={outcome} day={day} y={y} />
          ))}
        </g>
      )
    })}
  </svg>
)

/** What one day of the week says, in words. */
const useDayWords = (zone: string, dense: boolean) => {
  const t = useT(ScheduleMessages)
  return (day: LastWeekDay): string => {
    if (day.outcomes.length === 0) return t("lastWeek.dayNone")
    if (dense) {
      const ran = day.outcomes.filter((one) => one._tag === "OnTime" || one._tag === "Late").length
      return t("lastWeek.dayDense", { ran, of: day.outcomes.length })
    }
    const timeOf = (at: number) => wallOf(at, zone)?.time ?? ""
    const wordsOf = (one: Outcome): string => {
      switch (one._tag) {
        case "OnTime":
          return t("lastWeek.onTime", { time: timeOf(one.dueAt) })
        case "Late":
          return t("lastWeek.late", { time: timeOf(one.ranAt) })
        case "Missed":
          return one.why === "asleep"
            ? t("lastWeek.missedAsleep", { time: timeOf(one.dueAt) })
            : t("lastWeek.missedOff", { time: timeOf(one.dueAt) })
        case "Unknown":
          return ""
      }
    }
    return day.outcomes
      .map(wordsOf)
      .filter((words) => words !== "")
      .join(" · ")
  }
}

/** The replayed week, drawn and said: the head line, the drawing, a line a day. */
const WeekView = ({
  week,
  zone,
}: {
  readonly week: Extract<Week, { _tag: "Week" }>
  readonly zone: string
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const words = useDayWords(zone, week.dense)
  const { summary } = week
  const head =
    summary.of === 0
      ? t("lastWeek.nothingDue")
      : week.dense
        ? t("lastWeek.dense", { ran: summary.ran, of: summary.of })
        : t("lastWeek.summary", {
            ran: summary.ran,
            of: summary.of,
            onTime: summary.onTime,
            at: summary.onTimeAt ?? "",
            late: summary.late,
            missed: summary.missed,
          })
  const shown = week.dense ? week.days : week.days.filter((day) => day.outcomes.length > 0)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-small font-medium text-primary">{head}</p>
      {week.short === null ? null : (
        <p className="text-small text-secondary">{t("lastWeek.short", { n: week.short })}</p>
      )}
      {shown.length === 0 ? null : (
        <ul className="flex min-w-0 flex-col text-small text-secondary">
          {shown.map((day) => (
            <li key={day.start} className="flex gap-2">
              <span className="w-16 shrink-0">{f.date(day.start)}</span>
              <span className="min-w-0">{words(day)}</span>
            </li>
          ))}
        </ul>
      )}
      {shown.length === 0 ? null : <Drawing days={shown} />}
      <p className="text-small text-secondary">{t("lastWeek.measured")}</p>
    </div>
  )
}

/**
 * Last week in Daive: `when` replayed on the seven days before today, as Daive really ran (`look`
 * on `ListPresence`): what it would have done, never a promise for the next week. Its drawing is
 * `aria-hidden`; its text says it day by day.
 */
export const LastWeek = ({
  when,
  late,
  now,
  zone,
  title = true,
}: {
  readonly when: When
  readonly late: LatePolicy
  readonly now: number
  readonly zone: string
  /** Show its title « Last week in Daive »; off where the place already names it. */
  readonly title?: boolean
}) => {
  const t = useT(ScheduleMessages)
  const presence = useAtomValue(presenceAtom)
  const body = AsyncResult.isSuccess(presence) ? (
    <LastWeekOf when={when} late={late} now={now} zone={zone} presence={presence.value} />
  ) : AsyncResult.isFailure(presence) ? (
    <p className="text-small text-warning">{t("lastWeek.error")}</p>
  ) : (
    <ListSkeleton rows={2} />
  )
  return (
    <section aria-label={t("lastWeek.title")} className="flex min-w-0 flex-col gap-2">
      {title ? (
        <h3 className="text-small font-semibold text-primary">{t("lastWeek.title")}</h3>
      ) : null}
      {body}
    </section>
  )
}

const LastWeekOf = ({
  when,
  late,
  now,
  zone,
  presence,
}: {
  readonly when: When
  readonly late: LatePolicy
  readonly now: number
  readonly zone: string
  readonly presence: ReadonlyArray<Span>
}) => {
  const t = useT(ScheduleMessages)
  const week = lastWeekOf({ when, late, presence, now, zone })
  if (week._tag === "None") return <p className="text-small text-secondary">{t("lastWeek.none")}</p>
  return <WeekView week={week} zone={zone} />
}

/**
 * The line under the sentence when last week shows a miss: « Missed on Tue: Daive was not
 * running until 21:10. » Nothing otherwise; no time is proposed in my place.
 */
export const MissedLine = ({
  when,
  late,
  now,
  zone,
}: {
  readonly when: When
  readonly late: LatePolicy
  readonly now: number
  readonly zone: string
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const presence = useAtomValue(presenceAtom)
  if (!AsyncResult.isSuccess(presence)) return null
  const miss = lastMissOf(
    lastWeekOf({ when, late, presence: presence.value, now, zone }),
    presence.value,
  )
  if (miss === null) return null
  const words = { day: f.date(miss.dueAt), until: wallOf(miss.until, zone)?.time ?? "" }
  return (
    <p className="text-small text-warning">
      {miss.why === "asleep" ? t("sentence.missedAsleep", words) : t("sentence.missedOff", words)}
    </p>
  )
}
