import { Radio } from "lucide-react"
import type { ComponentType } from "react"
import { useId, useMemo, useState } from "react"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Checkbox } from "../primitives/Checkbox.tsx"
import { foldText } from "../primitives/comboboxOptions.ts"
import { SearchField } from "../primitives/SearchField.tsx"
import { Skeleton } from "../primitives/Skeleton.tsx"

/** A field of an event's data, as a script reads it: its name, and its type said in words. */
export interface EventPickerField {
  readonly name: string
  readonly type: string
}

/**
 * A kind of event the picker offers: its name (`value`, never shown: a dotted path means nothing
 * to the person), its label, what it is, and the fields of its data.
 */
export interface EventPickerKind {
  readonly value: string
  readonly label: string
  readonly description?: string | undefined
  readonly fields: ReadonlyArray<EventPickerField>
}

/** Where kinds come from, as the person thinks of them ("GitLab merge requests", "My events"). */
export interface EventPickerGroup {
  readonly id: string
  readonly label: string
  readonly icon?: ComponentType<{ readonly className?: string }> | undefined
  readonly kinds: ReadonlyArray<EventPickerKind>
}

export interface EventPickerProps {
  readonly groups: ReadonlyArray<EventPickerGroup>
  /** The kinds ticked, by name, in the order they were ticked; names it does not offer are kept. */
  readonly selected: ReadonlyArray<string>
  readonly onChange: (selected: ReadonlyArray<string>) => void
  /** The kinds are not read yet. */
  readonly loading?: boolean | undefined
  readonly invalid?: boolean | undefined
  /** Nothing can be ticked or unticked: what is ticked shows as it is. */
  readonly disabled?: boolean | undefined
  /** One kind at the most: ticking one unticks the one before (a script's event to run on). */
  readonly single?: boolean | undefined
  readonly "aria-label": string
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

/** From this many kinds, a search field filters them. */
const SEARCH_FROM = 8

/** How many fields a row names before "+N". */
const FIELDS_SHOWN = 5

/** Whether `kind` matches what is typed: its label, what it is, its fields, its group. Pure. */
export const eventKindMatches = (kind: EventPickerKind, group: string, query: string): boolean => {
  const words = foldText(query.trim())
  if (words === "") return true
  const haystack = foldText(
    [kind.label, kind.description ?? "", group, ...kind.fields.map((field) => field.name)].join(
      " ",
    ),
  )
  return words.split(/\s+/).every((word) => haystack.includes(word))
}

/**
 * `selected` with `value` ticked (`on`) or not, in the order it was ticked; `single`, `value` alone
 * once ticked. Pure.
 */
export const toggledEvents = (
  selected: ReadonlyArray<string>,
  value: string,
  on: boolean,
  single = false,
): ReadonlyArray<string> =>
  on
    ? single
      ? [value]
      : selected.includes(value)
        ? selected
        : [...selected, value]
    : selected.filter((one) => one !== value)

/**
 * The kinds of event to tick, grouped by where they come from: each says its label, what
 * it is and the fields of its data, never its dotted name. A search filters them once there are
 * many. Used by a monitor's events and, later, by an action's reactions.
 */
export const EventPicker = ({
  groups,
  selected,
  onChange,
  loading = false,
  invalid = false,
  disabled = false,
  single = false,
  className,
  ...aria
}: EventPickerProps) => {
  const t = useT(ComponentsMessages)
  const [query, setQuery] = useState("")
  const headingPrefix = useId()
  const count = groups.reduce((total, group) => total + group.kinds.length, 0)
  const shown = useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          kinds: group.kinds.filter((kind) => eventKindMatches(kind, group.label, query)),
        }))
        .filter((group) => group.kinds.length > 0),
    [groups, query],
  )
  const ticked = selected.filter((value) =>
    groups.some((group) => group.kinds.some((kind) => kind.value === value)),
  ).length

  return (
    // biome-ignore lint/a11y/useSemanticElements: a picker's frame (its summary, search and groups), as a settings group, not a form's fieldset.
    <div
      role="group"
      aria-label={aria["aria-label"]}
      aria-describedby={aria["aria-describedby"]}
      aria-invalid={invalid || undefined}
      className={`flex min-w-0 flex-col overflow-hidden rounded-lg border bg-surface ${invalid ? "border-danger" : "border-subtle"} ${className ?? ""}`}
      data-testid="event-picker"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-subtle bg-sunken/60 px-3 py-2">
        <Radio aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <span className="min-w-0 flex-1 truncate text-small text-secondary" aria-live="polite">
          {loading ? null : t("eventPickerSummary", { count: ticked })}
        </span>
        {count >= SEARCH_FROM ? (
          <SearchField
            size="sm"
            value={query}
            onChange={setQuery}
            placeholder={t("eventPickerSearch")}
            className="w-56"
          />
        ) : null}
      </div>
      {loading ? (
        <div className="flex flex-col gap-2 p-3" role="status" aria-label={t("loading")}>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      ) : count === 0 ? (
        <p className="px-3 py-3 text-small text-secondary">{t("eventPickerEmpty")}</p>
      ) : shown.length === 0 ? (
        <p className="px-3 py-3 text-small text-secondary">
          {t("eventPickerNoMatch", { query: query.trim() })}
        </p>
      ) : (
        <div className="flex max-h-[28rem] flex-col overflow-y-auto">
          {shown.map((group) => {
            const Icon = group.icon
            const headingId = `${headingPrefix}-${group.id}`
            return (
              <section key={group.id} aria-labelledby={headingId} className="flex flex-col">
                <h4
                  id={headingId}
                  className="sticky top-0 z-[1] flex items-center gap-1.5 border-b border-subtle bg-surface px-3 py-1.5 text-[11px] font-medium tracking-wide text-tertiary uppercase"
                >
                  {Icon === undefined ? null : <Icon className="size-3.5" />}
                  {group.label}
                </h4>
                <ul className="flex flex-col divide-y divide-subtle">
                  {group.kinds.map((kind) => {
                    const on = selected.includes(kind.value)
                    const more = kind.fields.length - FIELDS_SHOWN
                    return (
                      <li
                        key={kind.value}
                        data-event={kind.value}
                        className={`flex min-w-0 items-start gap-2.5 px-3 py-2 transition-colors ${on ? "bg-accent-soft/40" : disabled ? "" : "hover:bg-hover"}`}
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={on}
                          disabled={disabled}
                          onChange={(next) =>
                            onChange(toggledEvents(selected, kind.value, next, single))
                          }
                          label={
                            <span className="text-small font-medium text-primary">
                              {kind.label}
                            </span>
                          }
                          description={
                            <span className="flex min-w-0 flex-col gap-1">
                              {kind.description === undefined || kind.description === "" ? null : (
                                <span className="line-clamp-2 text-[12px] leading-snug text-tertiary">
                                  {kind.description}
                                </span>
                              )}
                              <span className="flex min-w-0 flex-wrap items-center gap-1">
                                <span className="text-[11px] text-tertiary">
                                  {kind.fields.length === 0
                                    ? t("eventPickerNoData")
                                    : t("eventPickerData")}
                                </span>
                                {kind.fields.slice(0, FIELDS_SHOWN).map((field) => (
                                  <span
                                    key={field.name}
                                    title={field.type}
                                    className="rounded-sm border border-subtle bg-sunken px-1 font-mono text-[11px] text-secondary"
                                  >
                                    {field.name}
                                  </span>
                                ))}
                                {more > 0 ? (
                                  <span className="text-[11px] text-tertiary">
                                    {t("eventPickerMoreFields", { n: more })}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                          }
                        />
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
