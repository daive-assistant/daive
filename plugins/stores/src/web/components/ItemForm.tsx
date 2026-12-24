import {
  isFileType,
  isListType,
  isRequiredField,
  literal,
  type RecordType,
  type Value,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Card, DateField, Field, SchemaFields, Select } from "@daive/sdk/ui"
import { inputFieldsOf } from "@daive/sdk/web"
import type { ReactNode } from "react"
import { StoresMessages } from "../../messages.ts"
import { fieldLabel, type Section } from "../../shared/store.ts"
import type { Draft } from "../model/draft.ts"

/** No value of a choice is this. */
const NONE = "$none"

/** What is wrong, by the place of the field (`tags.0`). */
export type FormIssues = Readonly<Record<string, ReactNode>>

interface ControlProps {
  readonly type: RecordType
  readonly field: string
  readonly value: Value | undefined
  readonly onChange: (value: Value | undefined) => void
  readonly issues: FormIssues
}

/** The control of one field of an item, by its type. */
const Control = ({ type, field, value, onChange, issues }: ControlProps) => {
  const t = useT(StoresMessages)
  const held = type.record[field]
  if (held === undefined) return null
  const about = type.about?.[field]
  const label = fieldLabel(type, field)
  const required = isRequiredField(type, field)
  const common = { label, help: about?.description, required, error: issues[field] }
  if (held === "date") {
    return (
      <Field {...common}>
        {(ids) => (
          <DateField
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            clearable={!required}
            value={typeof value === "string" ? value : null}
            onChange={(next) => onChange(next ?? undefined)}
          />
        )}
      </Field>
    )
  }
  // An optional choice can be taken back, which a plain select cannot do.
  if (typeof held === "object" && "choice" in held && !required) {
    return (
      <Field {...common}>
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            className="w-full max-w-80"
            value={typeof value === "string" ? value : NONE}
            onChange={(next) => onChange(next === NONE ? undefined : next)}
            options={[
              { value: NONE, label: t("form.none") },
              ...held.choice.map((one) => ({ value: one, label: one })),
            ]}
          />
        )}
      </Field>
    )
  }
  if (isFileType(held) || (isListType(held) && isFileType(held.list))) {
    return (
      <Field {...common}>
        {() => <p className="text-small text-tertiary">{t("form.file")}</p>}
      </Field>
    )
  }
  return (
    <SchemaFields
      fields={inputFieldsOf([
        {
          name: field,
          type: held,
          label: literal(label),
          ...(about?.description === undefined ? {} : { help: literal(about.description) }),
          required,
        },
      ])}
      values={{ [field]: value }}
      onChange={(_name, next) => onChange(next as Value | undefined)}
      issues={issues}
    />
  )
}

/** The form of an item, arranged as its store says. */
export const ItemForm = ({
  type,
  sections,
  values,
  onChange,
  issues = {},
}: {
  readonly type: RecordType
  readonly sections: ReadonlyArray<Section>
  readonly values: Draft
  readonly onChange: (field: string, value: Value | undefined) => void
  readonly issues?: FormIssues
}) => {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {sections.map((section, at) => (
        <Card key={at} padding="none" className="overflow-visible">
          {section.title === undefined && section.description === undefined ? null : (
            <div className="border-b border-subtle px-5 py-3">
              {section.title === undefined ? null : (
                <h2 className="text-heading font-semibold text-primary">{section.title}</h2>
              )}
              {section.description === undefined ? null : (
                <p className="text-small text-secondary">{section.description}</p>
              )}
            </div>
          )}
          <div className="grid gap-x-6 gap-y-5 px-5 py-5 @md:grid-cols-2">
            {section.fields.map(({ field, width }) => (
              <div key={field} className={`min-w-0 ${width === "half" ? "" : "@md:col-span-2"}`}>
                <Control
                  type={type}
                  field={field}
                  value={values[field]}
                  onChange={(value) => onChange(field, value)}
                  issues={issues}
                />
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  )
}
