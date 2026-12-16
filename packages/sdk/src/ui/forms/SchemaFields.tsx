import { Quote } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { isText, type TextOrNode, useWords, useWordsString } from "../internal/text.tsx"
import { Disclosure } from "../layout/Disclosure.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Checkbox } from "../primitives/Checkbox.tsx"
import { Chip } from "../primitives/Chip.tsx"
import { Input } from "../primitives/Input.tsx"
import { RadioGroup } from "../primitives/RadioGroup.tsx"
import { Select } from "../primitives/Select.tsx"
import { Switch } from "../primitives/Switch.tsx"
import { Textarea } from "../primitives/Textarea.tsx"
import { Field, type FieldIds } from "./Field.tsx"
import { FormSection } from "./FormSection.tsx"
import { ListField } from "./ListField.tsx"
import { type PathEntry, PathField } from "./PathField.tsx"
import { SecretField, type SecretStatusLike } from "./SecretField.tsx"
import {
  controlOf,
  type FieldDescriptor,
  type FieldGroup,
  groupFields,
  numberOf,
  shownValue,
} from "./schema.ts"

/** How the secrets of a form are read and written (a plugin's vault): never their values. */
export interface SecretBinding {
  readonly status: (name: string) => SecretStatusLike
  readonly save: (name: string, value: string) => Promise<void>
  readonly clear: (name: string) => Promise<void>
}

export interface SchemaFieldsProps {
  readonly fields: ReadonlyArray<FieldDescriptor>
  readonly values: Readonly<Record<string, unknown>>
  readonly onChange: (name: string, value: unknown) => void
  /** What is wrong, by field name. A group's "Advanced" opens itself when an issue lies inside. */
  readonly issues?: Readonly<Record<string, ReactNode>>
  /** Needed when a field is a `secret`. */
  readonly secrets?: SecretBinding | undefined
  /** Needed when a field is a `path`: lists a folder. */
  readonly browse?: ((dir: string) => Promise<ReadonlyArray<PathEntry>>) | undefined
  /** Remembers the "Advanced" folds of this form on this machine. */
  readonly persistKey?: string | undefined
  /** `card`: groups as rows in raised boxes (Settings); `plain`: stacked (the launch dialog). */
  readonly variant?: "plain" | "card" | undefined
}

/**
 * A form drawn from plain descriptors: each kind with its control, groups as
 * `FormSection`s, advanced fields under "Advanced", a prefilled field with its source, a read in
 * progress or failed said in the field.
 */
export const SchemaFields = ({
  fields,
  values,
  onChange,
  issues = {},
  secrets,
  browse,
  persistKey,
  variant = "plain",
}: SchemaFieldsProps) => {
  const words = useWords()
  const groups = groupFields(fields)
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {groups.map((group, index) => {
        const body = (
          <GroupBody
            group={group}
            values={values}
            onChange={onChange}
            issues={issues}
            secrets={secrets}
            browse={browse}
            persistKey={persistKey === undefined ? undefined : `${persistKey}.${index}`}
          />
        )
        return group.title === undefined ? (
          <div key={group.key} className="flex flex-col gap-5">
            {body}
          </div>
        ) : (
          <FormSection
            key={group.key}
            id={`group-${index}`}
            title={words(group.title)}
            variant={variant}
          >
            {body}
          </FormSection>
        )
      })}
    </div>
  )
}

interface GroupBodyProps {
  readonly group: FieldGroup
  readonly values: Readonly<Record<string, unknown>>
  readonly onChange: (name: string, value: unknown) => void
  readonly issues: Readonly<Record<string, ReactNode>>
  readonly secrets: SecretBinding | undefined
  readonly browse: ((dir: string) => Promise<ReadonlyArray<PathEntry>>) | undefined
  readonly persistKey: string | undefined
}

const GroupBody = ({
  group,
  values,
  onChange,
  issues,
  secrets,
  browse,
  persistKey,
}: GroupBodyProps) => {
  const t = useT(ComponentsMessages)
  const hidden = group.advanced.filter((field) => issues[field.name] !== undefined).length
  const render = (field: FieldDescriptor) => (
    <SchemaField
      key={field.name}
      field={field}
      value={values[field.name]}
      onChange={(value) => onChange(field.name, value)}
      issue={issues[field.name]}
      secrets={secrets}
      browse={browse}
    />
  )
  return (
    <>
      {group.fields.map(render)}
      {group.advanced.length === 0 ? null : (
        <Disclosure
          title={t("advanced")}
          meta={hidden > 0 ? t("issues", { n: hidden }) : undefined}
          open={hidden > 0 ? true : undefined}
          persistKey={persistKey}
        >
          <div className="flex flex-col gap-5">{group.advanced.map(render)}</div>
        </Disclosure>
      )}
    </>
  )
}

interface SchemaFieldProps {
  readonly field: FieldDescriptor
  readonly value: unknown
  readonly onChange: (value: unknown) => void
  readonly issue: ReactNode
  readonly secrets: SecretBinding | undefined
  readonly browse: ((dir: string) => Promise<ReadonlyArray<PathEntry>>) | undefined
}

/** One field of a `SchemaFields`. */
const SchemaField = ({ field, value, onChange, issue, secrets, browse }: SchemaFieldProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const say = useWordsString()
  const control = controlOf(field)
  const shown = shownValue(field, value)
  const reading = field.state === "reading"
  const failed = field.state === "failed"
  const placeholderOf = (placeholder: TextOrNode): string | undefined =>
    reading
      ? t("reading")
      : placeholder === undefined || placeholder === null
        ? undefined
        : isText(placeholder) || typeof placeholder === "string"
          ? say(placeholder)
          : undefined

  if (control === "switch") {
    return (
      <div className="flex flex-col gap-1">
        <Switch
          checked={shown === true}
          onChange={onChange}
          label={words(field.label)}
          description={field.help === undefined ? undefined : words(field.help)}
        />
        {issue === undefined ? null : <p className="pl-[42px] text-small text-danger">{issue}</p>}
      </div>
    )
  }

  const untrusted =
    field.trust === "team" || field.trust === "outside" ? (
      <Chip tone="warning" icon={Quote}>
        {t("untrusted")}
      </Chip>
    ) : null
  const v0 = field.code !== undefined
  const source = v0 ? undefined : field.source === undefined ? undefined : (
    <>
      <Chip>{words(field.source)}</Chip>
      {untrusted}
    </>
  )
  // v0's launch label line: "Branch  branch  ← team/api!42 · source_branch"; the control's
  // name stays the label alone.
  const aside = v0 ? (
    <>
      {field.code === "" ? null : (
        <span className="font-mono text-mono-sm font-normal text-secondary">{field.code}</span>
      )}
      {field.source === undefined ? null : (
        <span
          className={cx(
            "min-w-0 truncate font-normal text-tertiary",
            // Without the identifier, the source is a field's label: in words, not in mono.
            field.code === "" ? "text-small" : "font-mono text-mono-sm",
          )}
        >
          ← {words(field.source)}
        </span>
      )}
      {field.required ? null : (
        <span className="text-small font-normal text-tertiary">{t("optional")}</span>
      )}
      {untrusted === null ? null : <span className="self-center">{untrusted}</span>}
    </>
  ) : undefined
  const label = v0 ? (
    <span className="text-small font-medium text-primary">{words(field.label)}</span>
  ) : (
    words(field.label)
  )

  return (
    <Field
      label={label}
      labelAside={aside}
      required={v0 ? false : field.required}
      help={field.help === undefined ? undefined : words(field.help)}
      error={issue}
      warning={failed ? t("readFailed") : undefined}
      source={source}
      className={
        field.missing === true && issue === undefined
          ? "field-missing [&_:has(>input)]:border-waiting-dot/60 [&_textarea]:border-waiting-dot/60"
          : undefined
      }
    >
      {(ids) => {
        switch (field.kind) {
          case "text":
          case "url":
          case "branch":
            return (
              <Input
                {...controlProps(ids)}
                type={field.kind === "url" ? "url" : "text"}
                value={shown as string}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholderOf(field.placeholder)}
                state={reading ? "reading" : "idle"}
                spellCheck={field.kind === "text"}
                className={
                  field.kind === "text" ? undefined : "[&_input]:font-mono [&_input]:text-mono"
                }
              />
            )
          case "multiline":
          case "markdown":
            return (
              <Textarea
                {...controlProps(ids)}
                value={shown as string}
                onChange={(event) => onChange(event.target.value)}
                placeholder={reading ? t("reading") : undefined}
                autosize={{ minRows: field.rows ?? 3, maxRows: 14 }}
              />
            )
          case "number":
            return (
              <NumberInput
                ids={ids}
                value={value}
                onChange={onChange}
                min={field.min}
                max={field.max}
                step={field.step}
                unit={field.unit === undefined ? undefined : words(field.unit)}
                reading={reading}
              />
            )
          case "select":
            return (
              <Select
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={shown as string | null}
                onChange={onChange}
                options={field.options.map((option) => ({
                  value: option.value,
                  label: words(option.label),
                }))}
                className="w-full max-w-80"
              />
            )
          case "list":
            return (
              <ListField
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={shown as ReadonlyArray<string>}
                onChange={onChange}
                mono={field.item === "branch"}
                placeholder={placeholderOf(field.placeholder)}
              />
            )
          case "path":
            return browse === undefined ? (
              <Input
                {...controlProps(ids)}
                value={shown as string}
                onChange={(event) => onChange(event.target.value)}
              />
            ) : (
              <PathField
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={shown as string}
                onChange={onChange}
                browse={browse}
                directory={field.directory}
              />
            )
          case "secret":
            return secrets === undefined ? null : (
              <SecretField
                id={ids.id}
                aria-describedby={ids.describedBy}
                status={secrets.status(field.name)}
                onSave={(next) => secrets.save(field.name, next)}
                onClear={() => secrets.clear(field.name)}
              />
            )
          case "pick":
            return field.many ? (
              <fieldset
                aria-labelledby={ids.labelId}
                aria-describedby={ids.describedBy}
                className="flex flex-col gap-2"
              >
                {field.options.map((option) => {
                  const picked = (shown as ReadonlyArray<string>).includes(option.value)
                  return (
                    <Checkbox
                      key={option.value}
                      checked={picked}
                      onChange={(next) => {
                        const current = shown as ReadonlyArray<string>
                        onChange(
                          next
                            ? [...current, option.value]
                            : current.filter((kept) => kept !== option.value),
                        )
                      }}
                      label={words(option.label)}
                      description={option.meta === undefined ? undefined : words(option.meta)}
                    />
                  )
                })}
              </fieldset>
            ) : (
              <RadioGroup
                aria-labelledby={ids.labelId}
                aria-describedby={ids.describedBy}
                value={shown as string | null}
                onChange={onChange}
                options={field.options.map((option) => ({
                  value: option.value,
                  label: words(option.label),
                  description: option.meta === undefined ? undefined : words(option.meta),
                }))}
              />
            )
          case "toggle":
            return null
        }
      }}
    </Field>
  )
}

const controlProps = (ids: FieldIds) => ({
  id: ids.id,
  "aria-describedby": ids.describedBy,
  invalid: ids.invalid,
})

/** A number typed as text: "1." stays while typed; the form gets a number, or null. */
const NumberInput = ({
  ids,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  reading,
}: {
  readonly ids: FieldIds
  readonly value: unknown
  readonly onChange: (value: unknown) => void
  readonly min: number | undefined
  readonly max: number | undefined
  readonly step: number | undefined
  readonly unit: ReactNode
  readonly reading: boolean
}) => {
  const [text, setText] = useState(() => (typeof value === "number" ? String(value) : ""))
  useEffect(() => {
    const held = typeof value === "number" ? value : null
    if (numberOf(text) !== held) setText(held === null ? "" : String(held))
  }, [value])
  return (
    <Input
      {...controlProps(ids)}
      inputMode="decimal"
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onChange(numberOf(event.target.value))
      }}
      min={min}
      max={max}
      step={step}
      state={reading ? "reading" : "idle"}
      trailing={unit === undefined ? undefined : <span className="text-small">{unit}</span>}
      className="w-40 [&_input]:tabular-nums"
    />
  )
}
