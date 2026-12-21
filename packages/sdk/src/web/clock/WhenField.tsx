import { Plus, X } from "lucide-react"
import { useId, useState } from "react"
import {
  ClockMessages,
  perDayOf,
  type TimeOfDay,
  upcoming,
  WEEKDAYS,
  type Weekday,
  type When,
  whenIssue,
  whenText,
} from "../../contracts/index.ts"
import { calendarDayOf } from "../../i18n/index.ts"
import { useFormatters, useT, useText } from "../../i18n/react.tsx"
import { Checkbox, IconButton, Input, Select, useNow } from "../../ui/index.ts"
import { SdkWebMessages } from "../messages.ts"
import {
  atOfLocalInput,
  browserZone,
  localInputOf,
  sentenceRead,
  toggledDay,
  WHEN_KINDS,
  type WhenKind,
  whenOfKind,
  withoutTime,
  withTime,
} from "./whenModel.ts"

/** How many next times the preview says. */
const PREVIEW = 3

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** A time of day, as the browser's time field holds it; one it cannot hold is left as it was. */
const TimeInput = ({
  value,
  onChange,
  label,
}: {
  readonly value: TimeOfDay
  readonly onChange: (next: TimeOfDay) => void
  readonly label: string
}) => (
  <Input
    type="time"
    aria-label={label}
    className="w-32"
    value={value}
    onChange={(event) => {
      if (TIME_PATTERN.test(event.target.value)) onChange(event.target.value)
    }}
  />
)

/** The days a moment happens on, as toggles in week order, Monday first. */
const DaysInput = ({
  days,
  onChange,
}: {
  readonly days: ReadonlyArray<Weekday>
  readonly onChange: (next: readonly [Weekday, ...Array<Weekday>]) => void
}) => {
  const t = useT(SdkWebMessages)
  return (
    <fieldset aria-label={t("when.days")} className="m-0 flex flex-wrap gap-1 border-0 p-0">
      {WEEKDAYS.map((day) => {
        const on = days.includes(day)
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            aria-label={t(`when.dayName.${day}`)}
            onClick={() => onChange(toggledDay(days, day))}
            className={`h-control-sm w-9 rounded-md border text-small ${
              on
                ? "border-accent bg-accent-soft font-medium text-primary"
                : "border-subtle bg-surface text-secondary"
            }`}
          >
            {t(`when.day.${day}`)}
          </button>
        )
      })}
    </fieldset>
  )
}

export interface WhenFieldProps {
  readonly value: When
  readonly onChange: (next: When) => void
  /** The zone the preview reads wall times in: the browser's by default. */
  readonly zone?: string | undefined
}

/**
 * A moment, as a person says it (S6). At its head, a sentence ("every weekday at 9"): what it
 * reads (`whenWordsOf`) sets the moment, and the controls under it follow; one it cannot read
 * leaves the moment as it was and says so. Under it, its kind (Once, Every few minutes, On some days, Every month,
 * Cron expression), its parts, then the sentence it makes, how often it runs on a day, its next
 * times and why it cannot be kept, computed here, in the browser's zone: no server is asked. It
 * says that Daive runs it only while it is open and the machine is awake.
 */
export const WhenField = ({ value, onChange, zone }: WhenFieldProps) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const f = useFormatters()
  const now = useNow()
  const id = useId()
  const here = zone ?? browserZone()
  const [sentence, setSentence] = useState("")
  const read = sentenceRead(sentence, now, here)
  const say = (typed: string) => {
    setSentence(typed)
    const next = sentenceRead(typed, now, here)
    if (next._tag === "Read") onChange(next.when)
  }
  const issue = whenIssue(value, here, now)
  const next = issue === null ? upcoming(value, now, PREVIEW, here) : []
  const perDay = value._tag === "Once" || issue !== null ? null : perDayOf(value, here)

  const parts = (() => {
    switch (value._tag) {
      case "Once":
        return (
          <Input
            type="datetime-local"
            aria-label={t("when.onceAt")}
            className="w-56"
            value={localInputOf(value.at)}
            onChange={(event) => {
              const at = atOfLocalInput(event.target.value)
              if (at !== null) onChange({ ...value, at })
            }}
          />
        )
      case "Every":
        return (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="text-secondary">{t("when.every")}</span>
              <Input
                type="number"
                aria-label={t("when.minutes")}
                className="w-24"
                min={1}
                max={1440}
                value={value.minutes}
                onChange={(event) => {
                  const minutes = Math.round(Number(event.target.value))
                  if (minutes >= 1 && minutes <= 1440) onChange({ ...value, minutes })
                }}
              />
              <span className="text-secondary">{t("when.minutes")}</span>
            </div>
            <Checkbox
              checked={value.between !== undefined}
              label={t("when.between")}
              onChange={(on) => {
                const { between: _, ...rest } = value
                onChange(on ? { ...rest, between: ["09:00", "18:00"] } : rest)
              }}
            />
            {value.between === undefined ? null : (
              <div className="flex items-center gap-2">
                <TimeInput
                  label={t("when.from")}
                  value={value.between[0]}
                  onChange={(from) =>
                    onChange({ ...value, between: [from, value.between?.[1] ?? from] })
                  }
                />
                <TimeInput
                  label={t("when.to")}
                  value={value.between[1]}
                  onChange={(to) => onChange({ ...value, between: [value.between?.[0] ?? to, to] })}
                />
              </div>
            )}
            <DaysInput
              days={value.days ?? WEEKDAYS}
              onChange={(days) => {
                const { days: _, ...rest } = value
                onChange(days.length === WEEKDAYS.length ? rest : { ...rest, days })
              }}
            />
          </div>
        )
      case "Days":
        return (
          <div className="flex flex-col gap-2">
            <DaysInput days={value.days} onChange={(days) => onChange({ ...value, days })} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-secondary">{t("when.at")}</span>
              {value.at.map((time, index) => (
                <span key={`${index}-${time}`} className="flex items-center gap-0.5">
                  <TimeInput
                    label={t("when.time", { n: index + 1 })}
                    value={time}
                    onChange={(changed) => {
                      const [first, ...rest] = value.at.map((one, i) =>
                        i === index ? changed : one,
                      )
                      onChange({ ...value, at: [first ?? changed, ...rest] })
                    }}
                  />
                  {value.at.length === 1 ? null : (
                    <IconButton
                      icon={X}
                      size="sm"
                      label={t("when.removeTime", { time })}
                      onClick={() => onChange({ ...value, at: withoutTime(value.at, index) })}
                    />
                  )}
                </span>
              ))}
              <IconButton
                icon={Plus}
                size="sm"
                label={t("when.addTime")}
                onClick={() => onChange({ ...value, at: withTime(value.at) })}
              />
            </div>
          </div>
        )
      case "Monthly":
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Select<string>
              aria-label={t("when.dayOfMonth")}
              value={String(value.day)}
              options={[
                ...Array.from({ length: 31 }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                })),
                { value: "last", label: t("when.lastDay") },
              ]}
              onChange={(day) => onChange({ ...value, day: day === "last" ? "last" : Number(day) })}
            />
            <span className="text-secondary">{t("when.at")}</span>
            <TimeInput
              label={t("when.at")}
              value={value.at}
              onChange={(at) => onChange({ ...value, at })}
            />
          </div>
        )
      case "Cron":
        return (
          <Input
            aria-label={t("when.expression")}
            aria-describedby={`${id}-cron`}
            className="font-mono"
            value={value.expression}
            placeholder="0 9 * * 1-5"
            onChange={(event) => onChange({ ...value, expression: event.target.value })}
          />
        )
    }
  })()

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Input
          aria-label={t("when.sentence")}
          aria-describedby={read._tag === "Empty" ? undefined : `${id}-sentence`}
          aria-invalid={read._tag === "Unread" || undefined}
          placeholder={t("when.sentencePlaceholder")}
          value={sentence}
          onChange={(event) => say(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              say(sentence)
            }
          }}
        />
        {read._tag === "Unread" ? (
          <span id={`${id}-sentence`} role="status" className="text-small text-danger">
            {t("when.sentenceUnread")}
          </span>
        ) : read._tag === "Read" && read.assumedTime ? (
          <span id={`${id}-sentence`} className="text-small text-secondary">
            {t("when.sentenceAssumed")}
          </span>
        ) : null}
      </div>
      <Select<WhenKind>
        aria-label={t("when.runs")}
        className="w-60"
        value={value._tag}
        options={WHEN_KINDS.map((kind) => ({ value: kind, label: t(`when.kind.${kind}`) }))}
        onChange={(kind) => onChange(whenOfKind(kind, value, now))}
      />
      {parts}
      <div className="flex flex-col gap-0.5 text-small" aria-live="polite">
        {value._tag === "Cron" ? (
          <span id={`${id}-cron`} className="text-tertiary">
            {t("when.expressionHelp")}
          </span>
        ) : null}
        {issue === null ? (
          <>
            <span className="text-primary">
              {text(whenText(value))}
              {perDay === null || perDay <= 1
                ? null
                : ` · ${text(ClockMessages.text("perDay", { count: perDay }))}`}
            </span>
            <span className="text-secondary">
              {next.length === 0
                ? t("when.never")
                : t("when.next", {
                    times: next
                      .map((at) => `${f.day(calendarDayOf(at, here), now)} ${f.time(at)}`)
                      .join(" · "),
                  })}
            </span>
          </>
        ) : (
          <span role="alert" className="text-danger">
            {text(issue)}
          </span>
        )}
        <span className="text-tertiary">{t("when.awake")}</span>
      </div>
    </div>
  )
}
