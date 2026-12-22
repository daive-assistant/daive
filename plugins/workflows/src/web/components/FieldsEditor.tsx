import {
  checkValue,
  type InputSpec,
  isLiteral,
  isRequired,
  issueText,
  literal,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  Field,
  Input,
  ListField,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import { Plus } from "lucide-react"
import { useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import {
  addField,
  FIELD_TYPES,
  type FieldTypeKey,
  type FormOf,
  fieldReaders,
  fieldRef,
  fieldsOf,
  nameProblem,
  removeField,
  renameField,
  setField,
  typeKeyOf,
  withDefault,
  withRequired,
  withType,
  withTypeKey,
} from "../model/fields.ts"
import { FieldRow, NameField, ROWS } from "./FieldRows.tsx"

/** A change of the workflow; those of a same `group`, close in time, are one step of undo. */
export type Change = (
  next: (now: WorkflowDocument) => WorkflowDocument,
  group?: string | null,
) => void

/** The number a text writes; `undefined` for none, or not one. */
const numberIn = (text: string): number | undefined => {
  const written = text.trim().replace(",", ".")
  const value = Number(written)
  return written === "" || !Number.isFinite(value) ? undefined : value
}

/** The option that takes the default away: a value typed is trimmed, so none is called so. */
const NONE = " "

/**
 * The value a field takes when nothing gives one, in the control of its type. A target, a record
 * or a file has none.
 */
const DefaultField = ({
  spec,
  onChange,
}: {
  readonly spec: InputSpec
  readonly onChange: (value: Value | undefined) => void
}) => {
  const t = useT(WorkflowsMessages)
  const value = spec.default
  const wrong = value === undefined ? null : checkValue(spec.type, value)
  const key = typeKeyOf(spec.type)
  const [typed, setTyped] = useState(typeof value === "number" ? String(value) : "")
  if (key === null) return null
  const label = t("fields.default")
  const shown = typeof value === "string" ? value : ""
  const setText = (text: string) => onChange(text === "" ? undefined : text)
  return (
    <Field label={label} error={wrong === null ? undefined : <TextView text={issueText(wrong)} />}>
      {(ids) => {
        const wired = { id: ids.id, "aria-describedby": ids.describedBy, invalid: ids.invalid }
        switch (key) {
          case "boolean":
            return (
              <SegmentedControl
                aria-label={label}
                size="sm"
                value={value === true ? "yes" : value === false ? "no" : "none"}
                options={[
                  { value: "none", label: t("fields.none") },
                  { value: "yes", label: t("fields.yes") },
                  { value: "no", label: t("fields.no") },
                ]}
                onChange={(next) => onChange(next === "none" ? undefined : next === "yes")}
              />
            )
          case "choice": {
            const type = spec.type
            const choices = typeof type === "object" && "choice" in type ? type.choice : []
            return (
              <Select
                {...wired}
                size="sm"
                value={choices.includes(shown) ? shown : null}
                placeholder={t("fields.none")}
                options={[
                  { value: NONE, label: t("fields.none") },
                  ...choices.map((one) => ({ value: one, label: one })),
                ]}
                onChange={(next) => onChange(next === NONE ? undefined : next)}
              />
            )
          }
          case "list":
            return (
              <ListField
                {...wired}
                value={Array.isArray(value) ? value.filter((one) => typeof one === "string") : []}
                onChange={(next) => onChange(next.length === 0 ? undefined : next)}
              />
            )
          case "number":
            return (
              <Input
                {...wired}
                size="sm"
                inputMode="decimal"
                value={numberIn(typed) === value ? typed : value == null ? "" : `${value}`}
                onChange={(event) => {
                  setTyped(event.target.value)
                  onChange(numberIn(event.target.value))
                }}
              />
            )
          case "text":
          case "markdown":
            return (
              <Textarea
                {...wired}
                rows={2}
                value={shown}
                onChange={(event) => setText(event.target.value)}
              />
            )
          default:
            return (
              <Input
                {...wired}
                size="sm"
                {...(key === "date" ? { placeholder: "2027-01-31" } : {})}
                value={shown}
                onChange={(event) => setText(event.target.value)}
              />
            )
        }
      }}
    </Field>
  )
}

/**
 * The fields I am asked, one row each: a workflow's inputs, the form of a question. A row opens on
 * its name, its type, its label, its default and whether it must be filled.
 */
export const FieldsEditor = ({
  document,
  form,
  onChange,
}: {
  readonly document: WorkflowDocument
  readonly form: FormOf
  readonly onChange: Change
}) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const [open, setOpen] = useState<number | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const add = useRef<HTMLSpanElement | null>(null)
  const fields = fieldsOf(document, form)
  const names = fields.map((one) => one.name)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className={ROWS}>
        {fields.map((spec, index) => {
          const others = names.filter((_, at) => at !== index)
          const key = typeKeyOf(spec.type)
          const label = isLiteral(spec.label) ? spec.label.literal : text(spec.label)
          const group = `field:${form ?? ""}:${index}`
          const set = (next: InputSpec, part: string | null = null) =>
            onChange(
              (now) => setField(now, form, index, next),
              part === null ? null : `${group}:${part}`,
            )
          const typeWords = key === null ? t("fields.type.other") : t(`fields.type.${key}`)
          return (
            <FieldRow
              key={index}
              name={spec.name}
              label={label}
              type={isRequired(spec) ? typeWords : t("fields.optional", { type: typeWords })}
              open={open === index}
              onToggle={() => setOpen((now) => (now === index ? null : index))}
              invalid={
                nameProblem(spec.name, others, form) !== null ||
                (spec.default !== undefined && checkValue(spec.type, spec.default) !== null)
              }
              readers={fieldReaders(document, form, spec.name)}
              onRemove={() => {
                setOpen(null)
                onChange((now) => removeField(now, form, index))
                // The row goes with its button: the keyboard stays in the list.
                add.current?.querySelector("button")?.focus()
              }}
            >
              <div className="grid grid-cols-2 items-start gap-2">
                <NameField
                  name={spec.name}
                  others={others}
                  form={form}
                  focused={added === index}
                  onRename={(to) => onChange((now) => renameField(now, form, index, to))}
                />
                <Field label={t("fields.type")}>
                  {(ids) => (
                    <Select<FieldTypeKey | "other">
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      size="sm"
                      value={key ?? "other"}
                      options={[
                        ...FIELD_TYPES.map((one) => ({
                          value: one,
                          label: t(`fields.type.${one}`),
                        })),
                        ...(key === null
                          ? [{ value: "other" as const, label: t("fields.type.other") }]
                          : []),
                      ]}
                      onChange={(next) => {
                        if (next === "other" || next === key) return
                        set(withTypeKey(spec, next, [t("fields.first"), t("fields.second")]))
                      }}
                    />
                  )}
                </Field>
              </div>
              <Field label={t("fields.label")}>
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    size="sm"
                    value={label}
                    placeholder={spec.name}
                    onChange={(event) =>
                      set({ ...spec, label: literal(event.target.value) }, "label")
                    }
                    // A field with no label would be asked with no words.
                    onBlur={() => {
                      if (label.trim() === "") set({ ...spec, label: literal(spec.name) }, "label")
                    }}
                  />
                )}
              </Field>
              {typeof spec.type === "object" && "choice" in spec.type ? (
                <Field label={t("fields.choices")} help={t("fields.choicesHelp")}>
                  {(ids) => (
                    <ListField
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      value={
                        typeof spec.type === "object" && "choice" in spec.type
                          ? spec.type.choice
                          : []
                      }
                      // A choice of nothing is not a type: its last value stays.
                      onChange={(choice) => {
                        if (choice.length > 0) set(withType(spec, { choice }))
                      }}
                    />
                  )}
                </Field>
              ) : null}
              <DefaultField
                key={key}
                spec={spec}
                onChange={(value) => set(withDefault(spec, value), "default")}
              />
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <Switch
                  checked={isRequired(spec)}
                  label={<span className="text-small text-secondary">{t("fields.required")}</span>}
                  onChange={(required) => set(withRequired(spec, required))}
                />
                <code
                  className="min-w-0 truncate font-mono text-mono-sm text-tertiary"
                  title={t("fields.readAs")}
                >
                  {`{{ ${fieldRef(form, spec.name)} }}`}
                </code>
              </div>
            </FieldRow>
          )
        })}
      </ul>
      <span ref={add}>
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          onClick={() => {
            onChange((now) => addField(now, form, form === null ? "input" : "field"))
            setOpen(fields.length)
            setAdded(fields.length)
          }}
        >
          {t(form === null ? "fields.addInput" : "fields.addField")}
        </Button>
      </span>
    </div>
  )
}
