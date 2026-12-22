import {
  type LatePolicy,
  type TimeOfDay,
  upcoming,
  WEEKDAYS,
  type Weekday,
  type When,
  whenIssue,
  whenText,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  DateField,
  Disclosure,
  Field,
  FilterButton,
  IconButton,
  Input,
  RadioGroup,
  SegmentedControl,
  Select,
  Switch,
} from "@daive/sdk/ui"
import { atOfLocalInput, localInputOf, toggledDay, withoutTime, withTime } from "@daive/sdk/web"
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Check,
  Code,
  Plus,
  Repeat,
  Sun,
  X,
} from "lucide-react"
import { ScheduleMessages } from "../../../messages.ts"
import {
  amountsOf,
  cardOf,
  intervalIn,
  intervalOf,
  minutesOf,
  WHEN_CARDS,
  type WhenCard,
  whenOfCard,
} from "../../model/when.ts"
import { LastWeek, MissedLine } from "../LastWeek.tsx"
import { NextTimes } from "../NextTimes.tsx"
import type { ScheduleWorld } from "../world.ts"

/** How many next times the preview says. */
const NEXT_TIMES = 5

const CARD_ICONS = {
  once: CalendarDays,
  every: Repeat,
  daily: Sun,
  some: CalendarRange,
  monthly: CalendarClock,
  cron: Code,
} as const satisfies Record<WhenCard, typeof Sun>

const CARD_HELP = {
  once: "when.onceHelp",
  every: "when.everyHelp",
  daily: "when.dailyHelp",
  some: "when.someHelp",
  monthly: "when.monthlyHelp",
  cron: "when.cronHelp",
} as const satisfies Record<WhenCard, string>

/** Two cards a line beside Claude's panel, three from 420 px. */
export const CARDS = "[&>div]:grid-cols-2 [&>div]:@[420px]:grid-cols-3"

/** A time of day; the field emptied keeps the one it had. */
const TimeInput = ({
  value,
  onChange,
  label,
  id,
}: {
  readonly value: TimeOfDay
  readonly onChange: (next: TimeOfDay) => void
  readonly label: string
  readonly id?: string
}) => (
  <Input
    type="time"
    id={id}
    aria-label={label}
    value={value}
    className="w-32 tabular-nums"
    onChange={(event) => {
      if (event.target.value !== "") onChange(event.target.value)
    }}
  />
)

/** The days of the week, each on or off; the last one left stays on. */
const DaysInput = ({
  value,
  onChange,
}: {
  readonly value: ReadonlyArray<Weekday>
  readonly onChange: (next: readonly [Weekday, ...Array<Weekday>]) => void
}) => {
  const t = useT(ScheduleMessages)
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 text-small font-medium text-primary">{t("when.days")}</legend>
      <div className="flex flex-wrap gap-1.5">
        {WEEKDAYS.map((day) => {
          const on = value.includes(day)
          return (
            <FilterButton
              key={day}
              label={t(`when.day.${day}`)}
              icon={on ? Check : undefined}
              active={on}
              onClick={() => onChange(toggledDay(value, day))}
            />
          )
        })}
      </div>
    </fieldset>
  )
}

/** One or more times of day. */
const TimesInput = ({
  value,
  onChange,
}: {
  readonly value: readonly [TimeOfDay, ...Array<TimeOfDay>]
  readonly onChange: (next: readonly [TimeOfDay, ...Array<TimeOfDay>]) => void
}) => {
  const t = useT(ScheduleMessages)
  const setAt = (index: number, time: TimeOfDay) => {
    const [first, ...rest] = value.map((one, at) => (at === index ? time : one))
    onChange([first ?? time, ...rest])
  }
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 text-small font-medium text-primary">
        {t(value.length === 1 ? "when.time" : "when.times")}
      </legend>
      <div className="flex flex-wrap items-center gap-2">
        {value.map((time, index) => (
          // The times are a list I edit in place: their place is what tells them apart.
          <span key={index} className="flex items-center gap-0.5">
            <TimeInput
              value={time}
              label={t("when.timeAt", { n: index + 1 })}
              onChange={(next) => setAt(index, next)}
            />
            {value.length === 1 ? null : (
              <IconButton
                icon={X}
                size="sm"
                label={t("when.removeTime", { time })}
                onClick={() => onChange(withoutTime(value, index))}
              />
            )}
          </span>
        ))}
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange(withTime(value))}>
          {t("when.addTime")}
        </Button>
      </div>
    </fieldset>
  )
}

/** The fields of the kind of moment picked. */
const KindFields = ({
  when,
  onChange,
}: {
  readonly when: When
  readonly onChange: (next: When) => void
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  switch (when._tag) {
    case "Once": {
      const [day = "", time = "09:00"] = localInputOf(when.at).split("T")
      const setTo = (nextDay: string, nextTime: string) => {
        const at = atOfLocalInput(`${nextDay}T${nextTime}`)
        if (at !== null) onChange({ _tag: "Once", at })
      }
      return (
        <div className="flex flex-wrap items-end gap-4">
          <Field label={t("when.date")}>
            {(ids) => (
              <DateField
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={day}
                clearable={false}
                onChange={(next) => {
                  if (next !== null) setTo(next, time)
                }}
              />
            )}
          </Field>
          <Field label={t("when.time")}>
            {(ids) => (
              <TimeInput
                {...(ids.id === undefined ? {} : { id: ids.id })}
                label={t("when.time")}
                value={time}
                onChange={(next) => setTo(day, next)}
              />
            )}
          </Field>
        </div>
      )
    }
    case "Every": {
      const interval = intervalOf(when.minutes)
      const { between: _, ...always } = when
      return (
        <div className="flex min-w-0 flex-col gap-5">
          <fieldset>
            <legend className="mb-1.5 text-small font-medium text-primary">
              {t("when.interval")}
            </legend>
            <div className="flex flex-wrap items-center gap-2">
              <Select<string>
                aria-label={t("when.amount")}
                className="w-24"
                value={String(interval.amount)}
                options={amountsOf(interval).map((one) => ({
                  value: String(one),
                  label: f.number(one),
                }))}
                onChange={(next) =>
                  onChange({
                    ...when,
                    minutes: minutesOf({ unit: interval.unit, amount: Number(next) }),
                  })
                }
              />
              <SegmentedControl
                aria-label={t("when.unit")}
                value={interval.unit}
                options={[
                  { value: "minutes", label: t("when.minutes") },
                  { value: "hours", label: t("when.hours") },
                ]}
                onChange={(unit) => onChange({ ...when, minutes: minutesOf(intervalIn(unit)) })}
              />
            </div>
          </fieldset>
          <DaysInput
            value={when.days ?? WEEKDAYS}
            onChange={(days) => {
              const { days: __, ...rest } = when
              onChange(days.length === WEEKDAYS.length ? rest : { ...rest, days })
            }}
          />
          <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
            <Switch
              checked={when.between !== undefined}
              label={t("when.between")}
              onChange={(on) => onChange(on ? { ...always, between: ["08:00", "19:00"] } : always)}
            />
            {when.between === undefined ? null : (
              <span className="flex items-center gap-2 text-small text-secondary">
                <TimeInput
                  label={t("when.from")}
                  value={when.between[0]}
                  onChange={(from) =>
                    onChange({ ...always, between: [from, when.between?.[1] ?? from] })
                  }
                />
                <span aria-hidden>–</span>
                <TimeInput
                  label={t("when.to")}
                  value={when.between[1]}
                  onChange={(to) => onChange({ ...always, between: [when.between?.[0] ?? to, to] })}
                />
              </span>
            )}
          </div>
        </div>
      )
    }
    case "Days":
      return (
        <div className="flex min-w-0 flex-col gap-5">
          {cardOf(when) === "daily" ? null : (
            <DaysInput value={when.days} onChange={(days) => onChange({ ...when, days })} />
          )}
          <TimesInput value={when.at} onChange={(at) => onChange({ ...when, at })} />
        </div>
      )
    case "Monthly":
      return (
        <div className="flex flex-wrap items-start gap-4">
          <Field label={t("when.day")} help={t("when.dayHelp")}>
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="w-44"
                value={String(when.day)}
                options={[
                  ...Array.from({ length: 31 }, (_, at) => ({
                    value: String(at + 1),
                    label: t("when.dayNumber", { n: at + 1 }),
                  })),
                  { value: "last", label: t("when.lastDay") },
                ]}
                onChange={(day) =>
                  onChange({ ...when, day: day === "last" ? "last" : Number(day) })
                }
              />
            )}
          </Field>
          <Field label={t("when.time")}>
            {(ids) => (
              <TimeInput
                {...(ids.id === undefined ? {} : { id: ids.id })}
                label={t("when.time")}
                value={when.at}
                onChange={(at) => onChange({ ...when, at })}
              />
            )}
          </Field>
        </div>
      )
    case "Cron":
      return (
        <Field label={t("when.expression")} help={t("when.expressionHelp")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={when.expression}
              spellCheck={false}
              className="max-w-xs font-mono"
              onChange={(event) => onChange({ _tag: "Cron", expression: event.target.value })}
            />
          )}
        </Field>
      )
  }
}

/**
 * When it runs: the kind of moment as cards, its fields, then what it says and its next times.
 * Once is offered to a new one only: it is a launch, which a schedule kept in a file is not.
 */
export const WhenSection = ({
  when,
  late,
  world,
  offersOnce,
  onChange,
}: {
  readonly when: When
  readonly late: LatePolicy
  readonly world: ScheduleWorld
  readonly offersOnce: boolean
  readonly onChange: (next: When) => void
}) => {
  const t = useT(ScheduleMessages)
  const { now, zone } = world
  const card = cardOf(when)
  const wrong = whenIssue(when, zone, now)
  return (
    <>
      <RadioGroup<WhenCard>
        variant="cards"
        columns={3}
        className={CARDS}
        aria-label={t("when.kind")}
        value={card}
        options={WHEN_CARDS.filter((one) => offersOnce || one !== "once").map((one) => ({
          value: one,
          label: t(`when.${one}`),
          description: t(CARD_HELP[one]),
          icon: CARD_ICONS[one],
        }))}
        onChange={(next) => onChange(whenOfCard(next, when, now))}
      />
      <KindFields when={when} onChange={onChange} />
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-subtle bg-surface px-4 py-3">
        <p className="text-body font-medium text-primary">
          <TextView text={whenText(when)} />
        </p>
        {wrong !== null ? null : when._tag === "Once" ? (
          <p className="text-small text-secondary">{t("editor.launchOnce")}</p>
        ) : (
          <>
            <NextTimes times={upcoming(when, now, NEXT_TIMES, zone)} world={world} />
            <MissedLine when={when} late={late} now={now} zone={zone} />
          </>
        )}
      </div>
      {when._tag === "Once" || wrong !== null ? null : (
        <Disclosure title={t("lastWeek.title")} persistKey="schedules.lastWeek">
          <LastWeek when={when} late={late} now={now} zone={zone} title={false} />
        </Disclosure>
      )}
    </>
  )
}
