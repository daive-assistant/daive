import {
  assignable,
  type InputSpec,
  isFileType,
  isListType,
  isRecordType,
  isRequired,
  type TrustedValue,
  textOf,
  type Value,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  Field,
  IconButton,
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

/**
 * What a reference reads, grouped by where it comes from, the nearest first: each step before, then
 * the target, then the inputs.
 */
const referenceGroupsOf = (known: ReadonlyArray<Known>): ReadonlyArray<ReferenceGroup> => {
  const groups = new Map<string, Array<{ path: string; label: string }>>()
  for (const one of known) {
    const head = one.ref.split(".")[0] ?? one.ref
    const list = groups.get(head) ?? []
    list.push({ path: one.ref, label: one.label })
    groups.set(head, list)
  }
  return [...groups.entries()].reverse().map(([id, items]) => ({ id, label: id, items }))
}

/** A text of a step that may hold references: its label above, like every field of the panel. */
export const TextWithValues = ({
  label,
  value,
  onChange,
  known,
  offered = known,
  multiline = false,
}: {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  /** What a reference may read here. */
  readonly known: ReadonlyArray<Known>
  /** Those the choice shows, when only some fit (a list to go over). */
  readonly offered?: ReadonlyArray<Known>
  readonly multiline?: boolean
}) => (
  <Field label={label}>
    {(ids) => (
      <ReferenceField
        id={ids.id}
        aria-describedby={ids.describedBy}
        label={label}
        value={value}
        onChange={onChange}
        groups={referenceGroupsOf(offered)}
        known={(path) => known.some((one) => one.ref === path)}
        multiline={multiline}
      />
    )}
  </Field>
)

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
  /** Where it comes from when I give nothing, in words: the target; `null` when it is mine to give. */
  readonly fromTarget?: string | null
}

/**
 * One input of a step: a reference chip (`review.findings`), or the control of its type
 * (`inputFieldsOf`) for a value I type, with the real value of the last try underneath. A text
 * holds references among its words (`{{` opens the choice). A target, a record or a file is only ever a
 * reference. The references of another type are offered greyed, with why.
 */
export const GivenField = ({
  spec,
  value,
  onChange,
  known,
  last,
  fromTarget = null,
}: GivenFieldProps) => {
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
    (typeof spec.type === "object" && "target" in spec.type) ||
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

  const lastValue =
    last === undefined ? undefined : (
      <span className="block truncate" title={shownOf(last.value)}>
        {shownOf(last.value)}
      </span>
    )

  if (lone === null && !refOnly && !isText(spec) && field !== undefined && fromTarget === null) {
    // A number, a yes or no, a choice: the control of its type, which has its own label.
    return (
      <div className="flex flex-col gap-1.5" data-given={spec.name}>
        <SchemaFields
          fields={[field]}
          values={{ [spec.name]: value ?? spec.default ?? undefined }}
          onChange={(_name, next) =>
            onChange(next === undefined || next === "" ? undefined : (next as Value))
          }
        />
        <span>{pick}</span>
        {last === undefined ? null : <span className="text-small text-tertiary">{lastValue}</span>}
      </div>
    )
  }
  return (
    <div data-given={spec.name}>
      <Field
        label={label}
        required={fromTarget === null && isRequired(spec) && spec.default === undefined}
        help={lastValue}
      >
        {(ids) =>
          lone !== null ? (
            <span className="flex h-8 items-center gap-1">
              <Badge tone="accent" icon={Braces}>
                {lone.text}
              </Badge>
              <IconButton
                icon={X}
                size="sm"
                label={t("given.clear")}
                onClick={() => onChange(undefined)}
              />
            </span>
          ) : isText(spec) && fromTarget === null ? (
            <ReferenceField
              id={ids.id}
              aria-describedby={ids.describedBy}
              label={label}
              value={typeof value === "string" ? value : value === undefined ? "" : textOf(value)}
              onChange={(next) => onChange(next === "" ? undefined : next)}
              groups={groups}
              known={(path) => known.some((one) => one.ref === path)}
              multiline={field?.kind === "multiline" || field?.kind === "markdown"}
            />
          ) : (
            <span className="flex h-8 items-center gap-1">
              {fromTarget === null ? null : (
                <span className="text-body text-secondary">{fromTarget}</span>
              )}
              {pick}
            </span>
          )
        }
      </Field>
    </div>
  )
}
