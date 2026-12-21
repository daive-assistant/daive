import {
  assignable,
  type InputSpec,
  isFileType,
  isListType,
  isRecordType,
  type TrustedValue,
  textOf,
  type Value,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  Menu,
  type MenuEntry,
  ReferenceField,
  type ReferenceGroup,
  SchemaFields,
} from "@daive/sdk/ui"
import { inputFieldsOf } from "@daive/sdk/web"
import { Braces, X } from "lucide-react"
import { useMemo } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { Given } from "../../shared/document.ts"
import { type Known, loneRef, refText } from "../../shared/refs.ts"

/** What a reference reads, grouped by where it comes from: the inputs, the target, each step. */
export const referenceGroupsOf = (known: ReadonlyArray<Known>): ReadonlyArray<ReferenceGroup> => {
  const groups = new Map<string, Array<{ path: string; label: string }>>()
  for (const one of known) {
    const head = one.ref.split(".")[0] ?? one.ref
    const list = groups.get(head) ?? []
    list.push({ path: one.ref, label: one.label })
    groups.set(head, list)
  }
  return [...groups.entries()].map(([id, items]) => ({ id, label: id, items }))
}

/** Whether an input takes text that may hold references: a text field. */
const isText = (spec: InputSpec): boolean =>
  typeof spec.type === "string" &&
  ["string", "text", "markdown", "url", "branch", "path", "date"].includes(spec.type)

/** A value as it reads under the field: the last try's. */
const shownOf = (value: Value): string => (value === null ? "—" : textOf(value))

export interface GivenFieldProps {
  readonly spec: InputSpec
  readonly value: Given | undefined
  readonly onChange: (value: Given | undefined) => void
  /** What a reference may read where the step is (`knownAt`). */
  readonly known: ReadonlyArray<Known>
  /** What the step was given on the last try, once resolved; `undefined` before a try. */
  readonly last: TrustedValue | undefined
}

/**
 * One input of a step: a reference chip (`review.findings`), or the control of its type
 * (`inputFieldsOf`) for a value I type, with the real value of the last try underneath. A text
 * holds references among its words (`{{` opens the choice). A record or a file is only ever a
 * reference. The references of another type are offered greyed, with why.
 */
export const GivenField = ({ spec, value, onChange, known, last }: GivenFieldProps) => {
  const text = useText()
  const t = useT(WorkflowsMessages)
  const label = text(spec.label)
  const lone = typeof value === "string" ? loneRef(value) : null
  const fits = useMemo(
    () => known.filter((one) => assignable(one.type, spec.type)),
    [known, spec.type],
  )
  const groups = useMemo(() => referenceGroupsOf(fits), [fits])
  const refOnly =
    isRecordType(spec.type) ||
    isFileType(spec.type) ||
    (isListType(spec.type) && isRecordType(spec.type.list))
  const field = inputFieldsOf([spec])[0]

  const picker: ReadonlyArray<MenuEntry> = known.map((one) => ({
    key: one.ref,
    label: one.ref,
    description: one.label,
    ...(assignable(one.type, spec.type)
      ? { onSelect: () => onChange(refText(one.ref)) }
      : { disabledReason: t("given.wrongType", { input: spec.name }) }),
  }))
  // The nearest first: what the steps just before gave, then the inputs and the target.
  const ordered = [...picker].reverse()

  const pick = (
    <Menu
      aria-label={t("given.pick")}
      items={
        ordered.length === 0 ? [{ key: "none", label: t("given.none"), disabled: true }] : ordered
      }
      trigger={
        <Button variant="ghost" size="sm" icon={Braces} aria-label={t("given.pick")}>
          {t("given.pick")}
        </Button>
      }
    />
  )

  const control = (() => {
    if (lone !== null) {
      return (
        <span className="flex items-center gap-2">
          <Badge tone="accent" icon={Braces}>
            {lone.text}
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            icon={X}
            aria-label={t("given.clear")}
            onClick={() => onChange(undefined)}
          />
        </span>
      )
    }
    if (refOnly || field === undefined) return pick
    if (isText(spec)) {
      return (
        <ReferenceField
          label={label}
          value={typeof value === "string" ? value : value === undefined ? "" : textOf(value)}
          onChange={(next) => onChange(next === "" ? undefined : next)}
          groups={groups}
          known={(path) => known.some((one) => one.ref === path)}
          multiline={field.kind === "multiline" || field.kind === "markdown"}
        />
      )
    }
    return (
      <span className="flex flex-col gap-1">
        <SchemaFields
          fields={[field]}
          values={{ [spec.name]: value ?? spec.default ?? undefined }}
          onChange={(_name, next) =>
            onChange(next === undefined || next === "" ? undefined : (next as Value))
          }
        />
        <span>{pick}</span>
      </span>
    )
  })()

  return (
    <div className="flex flex-col gap-1" data-given={spec.name}>
      {refOnly || lone !== null || !isText(spec) ? (
        <span className="text-small font-medium text-secondary">{label}</span>
      ) : null}
      {control}
      {last === undefined ? null : (
        <span className="truncate text-small text-tertiary" title={shownOf(last.value)}>
          {shownOf(last.value)}
        </span>
      )}
    </div>
  )
}
