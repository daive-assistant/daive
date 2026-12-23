import { Plus, TriangleExclamationPoint, X } from "lucide-react"
import { useEffect, useState } from "react"
import type { FieldType } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Button, IconButton, Input, Select, Switch } from "../ui/index.ts"
import { eventTypeWordOf } from "./eventGroups.ts"
import {
  type ConditionScalar,
  conditionStartValueOf,
  type EventWhere,
  eventConditionFieldsOf,
  nextEventConditionOf,
  whereWithCondition,
  whereWithConditionField,
  whereWithoutCondition,
} from "./eventWhere.ts"
import { type EventWords, useEventTypeWords } from "./eventWords.ts"
import { SdkWebMessages } from "./messages.ts"

/** A number typed: kept as I type it, given back once it reads as one. */
export const NumberValue = ({
  value,
  onChange,
  label,
  disabled = false,
  className = "w-40",
}: {
  readonly value: number
  readonly onChange: (value: number) => void
  readonly label: string
  readonly disabled?: boolean | undefined
  readonly className?: string | undefined
}) => {
  const [typed, setTyped] = useState(String(value))
  useEffect(() => {
    setTyped((now) => (Number(now) === value && now.trim() !== "" ? now : String(value)))
  }, [value])
  return (
    <Input
      type="number"
      size="sm"
      aria-label={label}
      value={typed}
      disabled={disabled}
      onChange={(event) => {
        const next = event.target.value
        setTyped(next)
        if (next.trim() !== "" && Number.isFinite(Number(next))) onChange(Number(next))
      }}
      onBlur={() => setTyped(String(value))}
      className={className}
    />
  )
}

export interface ConditionValueProps {
  /** The field's type; `undefined` for a field its kind no longer declares (typed as text). */
  readonly type: FieldType | undefined
  readonly value: ConditionScalar
  readonly onChange: (value: ConditionScalar) => void
  /** Its accessible name ("Value of targetBranch"). */
  readonly label: string
  readonly disabled?: boolean | undefined
}

/** The value a condition holds, with the control its field's type asks for. */
export const ConditionValue = ({
  type,
  value,
  onChange,
  label,
  disabled = false,
}: ConditionValueProps) => {
  const t = useT(SdkWebMessages)
  if (type === "boolean") {
    const on = value === true
    // Named by its field, whatever its state; "Yes" or "No" shown next to it.
    return (
      <Switch
        checked={on}
        onChange={onChange}
        label={label}
        labelHidden
        description={on ? t("events.true") : t("events.false")}
        disabled={disabled}
        className="h-8"
      />
    )
  }
  if (type === "number" || type === "integer") {
    return (
      <NumberValue
        value={typeof value === "number" ? value : 0}
        onChange={onChange}
        label={label}
        disabled={disabled}
      />
    )
  }
  if (typeof type === "object" && "choice" in type) {
    const current = typeof value === "string" ? value : null
    return (
      <Select
        size="sm"
        aria-label={label}
        value={current}
        placeholder={t("events.valuePlaceholder")}
        options={type.choice.map((choice) => ({ value: choice, label: choice }))}
        onChange={onChange}
        disabled={disabled}
        className="w-48"
      />
    )
  }
  return (
    <Input
      size="sm"
      aria-label={label}
      value={typeof value === "string" ? value : String(value)}
      placeholder={t("events.valuePlaceholder")}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      className="w-56"
    />
  )
}

export interface EventConditionsProps {
  /** The event's full name (`data-event`), never shown. */
  readonly name: string
  /** The event in words (`useEventWords`); `null` for an event Daive does not know now. */
  readonly words: EventWords | null
  /** Its conditions: fields of its data, each held to a value. */
  readonly where: EventWhere
  readonly onChange: (where: EventWhere) => void
  /** "Remove", offered for an event Daive does not know (the picker no longer lists it). */
  readonly onRemove?: (() => void) | undefined
  readonly disabled?: boolean | undefined
}

/**
 * One event picked, with its conditions: each a field of its data held to a value, set by
 * "Add a condition". A list item (`<li>`): put it in a `<ul>`, one per event picked.
 */
export const EventConditions = ({
  name,
  words,
  where,
  onChange,
  onRemove,
  disabled = false,
}: EventConditionsProps) => {
  const t = useT(SdkWebMessages)
  const typeWords = useEventTypeWords()
  const kind = words?.kind
  const fields = kind === undefined ? [] : eventConditionFieldsOf(kind)
  const conditions = Object.entries(where)
  const next = kind === undefined ? null : nextEventConditionOf(kind, where)
  return (
    <li
      className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-subtle bg-surface px-3 py-2.5"
      data-event={name}
    >
      <div className="flex min-w-0 items-start gap-2">
        {words === null ? (
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            <TriangleExclamationPoint
              aria-hidden
              className="mt-0.5 size-3.5 shrink-0 text-waiting"
            />
            <div className="flex min-w-0 flex-col">
              <span className="text-small font-medium text-primary">{t("events.unknown")}</span>
              <span className="text-[12px] text-tertiary">{t("events.unknownHelp")}</span>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-small font-medium text-primary">{words.label}</span>
            <span className="text-[12px] text-tertiary">{words.source}</span>
          </div>
        )}
        {words === null && onRemove !== undefined ? (
          <Button variant="ghost" size="sm" icon={X} disabled={disabled} onClick={onRemove}>
            {t("events.remove")}
          </Button>
        ) : null}
      </div>
      {conditions.length === 0 ? (
        words === null ? null : (
          <p className="text-[12px] text-tertiary">{t("events.noCondition")}</p>
        )
      ) : (
        <ul className="flex min-w-0 flex-col gap-2">
          {conditions.map(([field, value]) => {
            const type = kind?.data.record[field]
            const known = fields.some((one) => one.name === field)
            const options = [
              ...fields.map((one) => ({
                value: one.name,
                label: <span className="font-mono text-[12px]">{one.name}</span>,
                description: typeWords(eventTypeWordOf(one.type)),
                ...(one.name !== field && one.name in where
                  ? { disabledReason: t("events.fieldTaken") }
                  : {}),
              })),
              ...(known
                ? []
                : [
                    {
                      value: field,
                      label: <span className="font-mono text-[12px]">{field}</span>,
                      disabledReason: t("events.notComparable"),
                    },
                  ]),
            ]
            return (
              <li key={field} className="flex min-w-0 flex-wrap items-center gap-2">
                <Select
                  size="sm"
                  aria-label={t("events.field")}
                  value={field}
                  options={options}
                  disabled={disabled || kind === undefined}
                  onChange={(to) => {
                    const toType = kind?.data.record[to]
                    if (to === field || toType === undefined) return
                    onChange(
                      whereWithConditionField(where, field, to, conditionStartValueOf(toType)),
                    )
                  }}
                  className="w-48"
                />
                <span className="text-small text-secondary">{t("events.equals")}</span>
                <ConditionValue
                  type={known ? type : undefined}
                  value={value}
                  label={t("events.value", { field })}
                  disabled={disabled}
                  onChange={(held) => onChange(whereWithCondition(where, field, held))}
                />
                <IconButton
                  icon={X}
                  size="sm"
                  label={t("events.removeCondition")}
                  disabled={disabled}
                  onClick={() => onChange(whereWithoutCondition(where, field))}
                />
              </li>
            )
          })}
        </ul>
      )}
      {kind === undefined ? null : (
        <div>
          <Button
            variant="ghost"
            size="sm"
            icon={Plus}
            disabled={disabled}
            disabledReason={
              next !== null
                ? undefined
                : fields.length === 0
                  ? t("events.noFields")
                  : t("events.allFields")
            }
            onClick={() => {
              if (next !== null) onChange(whereWithCondition(where, next.field, next.value))
            }}
          >
            {t("events.addCondition")}
          </Button>
        </div>
      )}
    </li>
  )
}
