import {
  type FieldType,
  isFileType,
  isLabelledRef,
  isListType,
  isRequiredField,
  type LabelledRef,
  literal,
  type RecordType,
  type Value,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Card,
  Combobox,
  type ComboboxOption,
  DateField,
  Field,
  Input,
  ListField,
  SchemaFields,
  Select,
} from "@daive/sdk/ui"
import { inputFieldsOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useCallback, useRef } from "react"
import { StoresMessages } from "../../messages.ts"
import { itemTitle } from "../../shared/items.ts"
import { EVERYTHING } from "../../shared/query.ts"
import { fieldLabel, itemTypeOf, type Section, titleFieldOf } from "../../shared/store.ts"
import { itemSchemasAtom, listItemsAtom, storesAtom } from "../data/atoms.ts"
import type { Draft } from "../model/draft.ts"

const OURS = "stores."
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

interface PickProps {
  readonly ids: {
    readonly id: string
    readonly describedBy: string | undefined
    readonly invalid: boolean
  }
  readonly kind: string
}

/** What I pick an item of the store `store` with: the options of a search, and the names seen. */
const useItemsOf = (store: string) => {
  const list = useAtomSet(listItemsAtom, { mode: "promise" })
  const stores = useAtomValue(storesAtom)
  const schemas = useAtomValue(itemSchemasAtom)
  const labels = useRef(new Map<string, string>())
  const entry = AsyncResult.isSuccess(stores)
    ? stores.value.find((one) => one.name === store)
    : undefined
  const document = entry?.document ?? null
  const schema = schemas.find((one) => one.name === document?.schema)
  const type = schema === undefined ? null : itemTypeOf(schema.type)
  const title = document === null || type === null ? "" : titleFieldOf(type, document)
  const options = useCallback(
    async (search: string): Promise<ReadonlyArray<ComboboxOption<string>>> => {
      const { items } = await list({ payload: { store, query: { ...EVERYTHING, search } } })
      return items.map((item) => {
        const label = type === null ? item.id : itemTitle(item, type, title)
        labels.current.set(item.id, label)
        return { value: item.id, label }
      })
    },
    [list, store, type, title],
  )
  const refOf = (id: string): LabelledRef => ({
    kind: `${OURS}${store}`,
    id,
    label: labels.current.get(id) ?? id,
  })
  return { options, refOf, labels: labels.current }
}

/** An item of another store of mine, picked by its name. */
const ItemPicker = ({
  ids,
  kind,
  value,
  onChange,
}: PickProps & {
  readonly value: Value | undefined
  readonly onChange: (value: Value | undefined) => void
}) => {
  const t = useT(StoresMessages)
  const { options, refOf, labels } = useItemsOf(kind.slice(OURS.length))
  const held = value !== undefined && isLabelledRef(value) ? value : null
  if (held !== null) labels.set(held.id, held.label)
  return (
    <Combobox
      id={ids.id}
      aria-describedby={ids.describedBy}
      invalid={ids.invalid}
      options={options}
      value={held?.id ?? null}
      onChange={(id) => onChange(id === null ? undefined : refOf(id))}
      labelOf={(id) => labels.get(id) ?? id}
      placeholder={t("form.pick")}
    />
  )
}

const ItemsPicker = ({
  ids,
  kind,
  value,
  onChange,
}: PickProps & {
  readonly value: ReadonlyArray<Value>
  readonly onChange: (value: ReadonlyArray<Value>) => void
}) => {
  const t = useT(StoresMessages)
  const { options, refOf, labels } = useItemsOf(kind.slice(OURS.length))
  const held = value.filter(isLabelledRef)
  for (const one of held) labels.set(one.id, one.label)
  return (
    <Combobox
      multiple
      id={ids.id}
      aria-describedby={ids.describedBy}
      invalid={ids.invalid}
      options={options}
      value={held.map((one) => one.id)}
      onChange={(next) => onChange(next.map(refOf))}
      labelOf={(id) => labels.get(id) ?? id}
      placeholder={t("form.pick")}
    />
  )
}

/** The text of a reference: a target I typed, or the name of the one it holds. */
const typedOf = (value: Value | undefined): string =>
  value === undefined
    ? ""
    : isLabelledRef(value)
      ? value.label
      : typeof value === "string"
        ? value
        : ""

/** A target of another plugin: its address or its reference, read by its kind when I save. */
const TypedTarget = ({
  ids,
  value,
  onChange,
}: Pick<PickProps, "ids"> & {
  readonly value: Value | undefined
  readonly onChange: (value: Value | undefined) => void
}) => {
  const t = useT(StoresMessages)
  // Typed back as it was, it is the same target: its name alone may not read as one.
  const first = useRef(value)
  return (
    <Input
      id={ids.id}
      aria-describedby={ids.describedBy}
      invalid={ids.invalid}
      value={typedOf(value)}
      placeholder={t("form.target")}
      onChange={({ target }) =>
        onChange(target.value === typedOf(first.current) ? first.current : target.value)
      }
    />
  )
}

const targetIn = (type: FieldType): string | null =>
  typeof type === "object" && "target" in type ? type.target : null

/** The control of one field of an item, by its type. */
const Control = ({ type, field, value, onChange, issues }: ControlProps) => {
  const t = useT(StoresMessages)
  const held = type.record[field]
  if (held === undefined) return null
  const about = type.about?.[field]
  const label = fieldLabel(type, field)
  const required = isRequiredField(type, field)
  const common = { label, help: about?.description, required, error: issues[field] }
  const kind = targetIn(held)
  const listed = isListType(held) ? targetIn(held.list) : null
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
  if (kind !== null) {
    return (
      <Field {...common}>
        {(ids) =>
          kind.startsWith(OURS) ? (
            <ItemPicker ids={ids} kind={kind} value={value} onChange={onChange} />
          ) : (
            <TypedTarget ids={ids} value={value} onChange={onChange} />
          )
        }
      </Field>
    )
  }
  if (listed !== null) {
    const all = Array.isArray(value) ? (value as ReadonlyArray<Value>) : []
    return (
      <Field {...common}>
        {(ids) =>
          listed.startsWith(OURS) ? (
            <ItemsPicker ids={ids} kind={listed} value={all} onChange={onChange} />
          ) : (
            <ListField
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={all.map(typedOf)}
              onChange={(next) =>
                onChange(next.map((text) => all.find((one) => typedOf(one) === text) ?? text))
              }
              placeholder={t("form.target")}
            />
          )
        }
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
