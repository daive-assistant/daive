// The rows of a type as fields: what `SpecsEditor` and `SchemaEditor` both edit.

import { useAtomValue } from "@effect/atom-react"
import { Plus, RefreshCw, Search, Shapes } from "lucide-react"
import { createContext, type ReactNode, useContext, useRef, useState } from "react"
import {
  ANY_KIND,
  changesSeen,
  depthOf,
  type FieldType,
  fieldsIn,
  followSchemas,
  type Issue,
  isListType,
  isRecordType,
  issueText,
  referenceTo,
  relatableSchemas,
  type SpecsKind,
  schemaOf,
  someType,
  TYPE_LIMITS,
} from "../contracts/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import {
  Button,
  Combobox,
  type ComboboxOption,
  Field,
  Input,
  ListField,
  SegmentedControl,
  Select,
  Switch,
} from "../ui/index.ts"
import { namedSchemasAtom } from "./catalog.ts"
import { FIELD_ROWS, FieldRow, NameField } from "./FieldRows.tsx"
import { SdkWebMessages } from "./messages.ts"
import { ReferencedType, SchemaDialog } from "./NamedTypes.tsx"
import { usePluginName } from "./pluginName.ts"
import {
  type Entry,
  entriesOf,
  freeName,
  recordOf,
  relationIn,
  TYPE_KEYS,
  type TypeKey,
  typeKeyOf,
  typeOfKey,
} from "./specs.ts"
import { useTypeWords } from "./typeWords.ts"

/** How a value is read elsewhere, by its path (`{{ input.person.city }}`); `null`: it is not. */
export type RefOf = ((path: ReadonlyArray<string>) => string | null) | undefined

/** The whole name of the schema being edited, which nothing in it may refer to; `null` for none. */
export const EditedSchema = createContext<string | null>(null)

export const Problems = ({
  issues,
  className = "px-2.5 pb-2",
}: {
  readonly issues: ReadonlyArray<Issue>
  readonly className?: string
}) =>
  issues.length === 0 ? null : (
    <ul className={`flex flex-col gap-0.5 ${className}`}>
      {issues.map((issue, index) => (
        <li key={`${issue.code}-${index}`} className="text-small text-danger">
          <TextView text={issueText(issue)} />
        </li>
      ))}
    </ul>
  )

export interface EntriesProps {
  /** Whose rows: the inputs, the outputs, or the fields of an object in one. */
  readonly kind: SpecsKind | "field"
  readonly entries: ReadonlyArray<Entry>
  /** The names that lead to them from the input or output that holds them. */
  readonly path: ReadonlyArray<string>
  /** How deep their types are, lists counted (`TYPE_LIMITS.depth`). */
  readonly depth?: number
  /** How many more fields the input or output that holds them may have; unsaid: each row has its own. */
  readonly room?: number | undefined
  readonly reserved?: ReadonlyArray<string> | undefined
  readonly refOf?: RefOf
  readonly stillRead?: ((name: string) => string | null) | undefined
  readonly place?: (index: number) => string
  readonly issuesOf?: (index: number) => ReadonlyArray<Issue>
  readonly note?: (index: number) => ReactNode
  readonly extra?: (index: number) => ReactNode
  readonly onEdit: (index: number, edit: Partial<Entry>, typing: string | null) => void
  readonly onRemove: (index: number) => void
  readonly onAdd: (name: string) => void
  readonly add?: ReactNode
  /** What it says with no row; unsaid: that nothing is there yet, or that any object fits. */
  readonly none?: string | undefined
}

/** The rows of the inputs, of the outputs, or of an object's fields. */
export const Entries = ({
  kind,
  entries,
  path,
  depth = 0,
  room,
  reserved,
  refOf,
  stillRead,
  place,
  issuesOf = () => [],
  note,
  extra,
  onEdit,
  onRemove,
  onAdd,
  add,
  none,
}: EntriesProps) => {
  const t = useT(SdkWebMessages)
  const typeWords = useTypeWords()
  const schemas = useAtomValue(namedSchemasAtom)
  const [open, setOpen] = useState<number | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const adding = useRef<HTMLSpanElement | null>(null)
  const names = entries.map((one) => one.name)
  const parent = path.at(-1)
  const full = room !== undefined && room <= 0
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {entries.length === 0 ? (
        <p className="text-small text-tertiary">
          {none ?? t(kind === "field" ? "specs.noFields" : "specs.none")}
        </p>
      ) : (
        <ul className={FIELD_ROWS}>
          {entries.map((entry, index) => {
            const { name, type, label, description, required } = entry
            const issues = issuesOf(index)
            const here = [...path, name]
            const words = typeWords(type)
            const said = note?.(index)
            const read = refOf?.(here) ?? null
            const free = room ?? TYPE_LIMITS.fields - fieldsIn(type)
            return (
              <FieldRow
                key={index}
                name={name}
                at={place?.(index)}
                label={
                  <>
                    {label === name ? null : label}
                    {said === undefined || said === null ? null : (
                      <span className="ml-2 text-tertiary">{said}</span>
                    )}
                  </>
                }
                type={required ? words : t("specs.optional", { type: words })}
                open={open === index}
                onToggle={() => setOpen((now) => (now === index ? null : index))}
                invalid={issues.length > 0}
                mark={
                  changesSeen(followSchemas(type, schemas)).length > 0 ? (
                    <RefreshCw
                      role="img"
                      aria-label={t("schemas.changed")}
                      className="size-3.5 shrink-0 text-waiting"
                    />
                  ) : null
                }
                problems={<Problems issues={issues} />}
                stillRead={stillRead?.(name) ?? null}
                onRemove={() => {
                  setOpen(null)
                  onRemove(index)
                  // The row goes with its button: the keyboard stays in the list.
                  adding.current?.querySelector("button")?.focus()
                }}
              >
                <div className="grid grid-cols-2 items-start gap-2">
                  <NameField
                    name={name}
                    others={names.filter((_, at) => at !== index)}
                    reserved={reserved}
                    free={kind === "field"}
                    focused={added === index}
                    onRename={(to) => onEdit(index, { name: to }, null)}
                  />
                  <TypeSelect
                    label={t("specs.type")}
                    type={type}
                    depth={depth}
                    room={free + fieldsIn(type)}
                    onChange={(next) => onEdit(index, { type: next }, null)}
                  />
                </div>
                <TypeDetails
                  type={type}
                  name={name}
                  path={here}
                  depth={depth}
                  room={free}
                  refOf={refOf}
                  onChange={(next, typing) =>
                    onEdit(index, { type: next }, typing === null ? null : `type.${typing}`)
                  }
                />
                <TextLine
                  label={t("specs.label")}
                  value={label}
                  placeholder={name}
                  onChange={(next) => onEdit(index, { label: next }, "label")}
                  // An input with no label would be asked with no words.
                  onBlur={() => {
                    if (kind !== "field" && label.trim() === "") {
                      onEdit(index, { label: name }, "label")
                    }
                  }}
                />
                <TextLine
                  label={t(kind === "inputs" ? "specs.help" : `specs.description.${kind}`)}
                  value={description}
                  onChange={(next) => onEdit(index, { description: next }, "description")}
                />
                {extra?.(index)}
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <Switch
                    checked={required}
                    label={<span className="text-small text-secondary">{t("specs.required")}</span>}
                    onChange={(next) => onEdit(index, { required: next }, null)}
                  />
                  {read === null ? null : (
                    <code
                      className="min-w-0 truncate font-mono text-mono-sm text-tertiary"
                      title={t("specs.readAs")}
                    >
                      {read}
                    </code>
                  )}
                </div>
              </FieldRow>
            )
          })}
        </ul>
      )}
      {add ?? (
        <span ref={adding} className="w-fit">
          <Button
            variant={kind === "field" ? "ghost" : "secondary"}
            size="sm"
            icon={Plus}
            disabled={full}
            aria-label={parent === undefined ? undefined : t("specs.addTo", { name: parent })}
            onClick={() => {
              onAdd(freeName(names, kind === "inputs" ? "input" : "field"))
              setOpen(entries.length)
              setAdded(entries.length)
            }}
          >
            {t(`specs.add.${kind}`)}
          </Button>
        </span>
      )}
      {full ? (
        <p className="text-small text-tertiary">{t("specs.full", { max: TYPE_LIMITS.fields })}</p>
      ) : null}
    </div>
  )
}

const TextLine = ({
  label,
  value,
  placeholder,
  onChange,
  onBlur,
}: {
  readonly label: string
  readonly value: string
  readonly placeholder?: string
  readonly onChange: (value: string) => void
  readonly onBlur?: () => void
}) => (
  <Field label={label}>
    {(ids) => (
      <Input
        id={ids.id}
        aria-describedby={ids.describedBy}
        size="sm"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    )}
  </Field>
)

/** A type picked in the list: a plain one, the one it is (`file`, a reference), or a schema. */
type TypeChoice = TypeKey | "file" | "more" | `schema:${string}`

/**
 * The type of a field or of an item: a plain one, or a reference to a named schema, mine at hand and the
 * others searched. What could not be written here (too deep, too many fields) is not offered.
 */
const TypeSelect = ({
  label,
  type,
  depth,
  room,
  onChange,
}: {
  readonly label: string
  readonly type: FieldType
  readonly depth: number
  /** How many fields it may have, itself included. */
  readonly room: number
  readonly onChange: (type: FieldType) => void
}) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const typeWords = useTypeWords()
  const without = useContext(EditedSchema)
  const [searching, setSearching] = useState(false)
  const all = useAtomValue(namedSchemasAtom)
  const schemas = all.filter(
    (one) =>
      depth + depthOf(one.type) <= TYPE_LIMITS.depth &&
      fieldsIn(one.type) <= room &&
      // A schema is never in itself.
      (without === null ||
        (one.name !== without && !someType(one.type, (inner) => schemaOf(inner) === without))),
  )
  const mine = schemas.filter((one) => one.mine === true)
  const from = schemaOf(type)
  const key: TypeChoice =
    from !== null
      ? `schema:${from}`
      : // Several items are one relation still: how many is said under it.
        relationIn(type) !== null
        ? "target"
        : typeKeyOf(type)
  const offered = TYPE_KEYS.filter(
    (one) => depth < TYPE_LIMITS.depth || (one !== "record" && one !== "list") || one === key,
  )
  const group = t("schemas.mine")
  return (
    <Field label={label}>
      {(ids) => (
        <>
          <Select<TypeChoice>
            id={ids.id}
            aria-describedby={ids.describedBy}
            size="sm"
            value={key}
            options={[
              ...offered.map((one) => ({ value: one, label: t(`type.${one}`) })),
              // Written in the JSON, or by a template: it stays until another one is chosen.
              ...(key === "file" ? [{ value: key, label: typeWords(type) }] : []),
              ...mine.map((one) => ({
                value: `schema:${one.name}` as const,
                label: show(one.label),
                icon: Shapes,
                group,
              })),
              ...(from !== null && !mine.some((one) => one.name === from)
                ? [{ value: key, label: typeWords(type), icon: Shapes, group }]
                : []),
              ...(schemas.length === 0
                ? []
                : [{ value: "more" as const, label: t("schemas.more"), icon: Search, group }]),
            ]}
            onChange={(next) => {
              if (next === key || next === "file") return
              if (next === "more") return setSearching(true)
              if (next.startsWith("schema:")) {
                const schema = schemas.find((one) => `schema:${one.name}` === next)
                if (schema !== undefined) onChange(referenceTo(schema))
                return
              }
              onChange(
                typeOfKey(
                  next as TypeKey,
                  [t("specs.first"), t("specs.second")],
                  relatableSchemas(all)[0]?.name,
                ),
              )
            }}
          />
          {searching ? (
            <SchemaDialog
              schemas={schemas}
              onClose={() => setSearching(false)}
              onPick={(schema) => {
                setSearching(false)
                onChange(referenceTo(schema))
              }}
            />
          ) : null}
        </>
      )}
    </Field>
  )
}

/** One type by itself, whatever it is: its select, and what it is made of under it. */
export const TypeEditor = ({
  label,
  name,
  type,
  onChange,
}: {
  readonly label: string
  /** Whose type it is, in words. */
  readonly name: string
  readonly type: FieldType
  readonly onChange: (type: FieldType) => void
}) => (
  <div className="flex min-w-0 flex-col gap-3">
    <TypeSelect label={label} type={type} depth={0} room={TYPE_LIMITS.fields} onChange={onChange} />
    <TypeDetails
      type={type}
      name={name}
      path={[]}
      depth={0}
      room={TYPE_LIMITS.fields - fieldsIn(type)}
      onChange={onChange}
    />
  </div>
)

/** What a relation points to, and whether it holds one item or several. */
const RelationDetails = ({
  to,
  many,
  single,
  onChange,
}: {
  readonly to: string
  readonly many: boolean
  /** Only one can be held here. */
  readonly single: boolean
  readonly onChange: (to: string, many: boolean) => void
}) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const pluginName = usePluginName()
  const schemas = relatableSchemas(useAtomValue(namedSchemasAtom))
  const options: ReadonlyArray<ComboboxOption<string>> = [
    ...schemas.map((one) => ({
      value: one.name,
      label: show(one.label),
      icon: Shapes,
      meta: one.mine === true ? t("schemas.custom") : pluginName(one.plugin),
      ...(one.description === "" ? {} : { description: one.description }),
      keywords: [one.name],
    })),
    { value: ANY_KIND, label: t("relation.any"), description: t("relation.anyHelp") },
  ]
  return (
    <div className={NESTED}>
      <Field label={t("relation.to")} help={t("relation.toHelp")}>
        {(ids) => (
          <Combobox
            id={ids.id}
            aria-describedby={ids.describedBy}
            size="sm"
            options={options}
            value={to}
            // A relation to nothing is not one: the last one stays.
            onChange={(next) => {
              if (next !== null) onChange(next, many)
            }}
          />
        )}
      </Field>
      <Field label={t("relation.count")}>
        {() => (
          <SegmentedControl
            aria-label={t("relation.count")}
            size="sm"
            value={many ? "many" : "one"}
            onChange={(next) => onChange(to, next === "many")}
            options={[
              { value: "one", label: t("relation.one") },
              { value: "many", label: t("relation.many"), disabled: single && !many },
            ]}
          />
        )}
      </Field>
    </div>
  )
}

/** What a type is made of: the values of a choice, the items of a list, the fields of an object. */
export const TypeDetails = ({
  type,
  name,
  path,
  room,
  depth,
  refOf,
  onChange,
  none,
}: {
  readonly type: FieldType
  /** Whose type it is, in words. */
  readonly name: string
  readonly path: ReadonlyArray<string>
  /** How many more fields the input or output that holds it may have. */
  readonly room: number
  readonly depth: number
  readonly refOf?: RefOf
  readonly onChange: (type: FieldType, typing: string | null) => void
  /** What an object of no field says; unsaid: that any object fits. */
  readonly none?: string | undefined
}): ReactNode => {
  const t = useT(SdkWebMessages)
  if (schemaOf(type) !== null) {
    return <ReferencedType type={type} onChange={(next) => onChange(next, null)} />
  }
  const relation = relationIn(type)
  if (relation !== null) {
    return (
      <RelationDetails
        {...relation}
        // Several are a list: one level more.
        single={depth >= TYPE_LIMITS.depth}
        onChange={(to, many) =>
          onChange(
            many ? { ...(isListType(type) ? type : {}), list: { target: to } } : { target: to },
            null,
          )
        }
      />
    )
  }
  if (isListType(type)) {
    return (
      <div className={NESTED}>
        <TypeSelect
          label={t("specs.itemType")}
          type={type.list}
          depth={depth + 1}
          room={room + fieldsIn(type.list)}
          onChange={(list) => onChange({ ...type, list }, null)}
        />
        <TypeDetails
          type={type.list}
          name={t("specs.itemOf", { name })}
          path={path}
          room={room}
          depth={depth + 1}
          // What an item holds is read by going over the list, not by its path.
          onChange={(list, typing) => onChange({ ...type, list }, typing)}
        />
      </div>
    )
  }
  if (isRecordType(type)) {
    const entries = entriesOf(type)
    const give = (next: ReadonlyArray<Entry>, typing: string | null) =>
      onChange(recordOf(next), typing)
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset would take a legend drawn above
      <div role="group" aria-label={t("specs.fieldsOf", { name })} className={NESTED}>
        <Entries
          kind="field"
          entries={entries}
          path={path}
          depth={depth + 1}
          room={room}
          refOf={refOf}
          none={none}
          onEdit={(index, edit, typing) =>
            give(
              entries.map((one, at) => (at === index ? { ...one, ...edit } : one)),
              typing === null ? null : `${index}.${typing}`,
            )
          }
          onRemove={(index) =>
            give(
              entries.filter((_, at) => at !== index),
              null,
            )
          }
          onAdd={(added) =>
            give(
              [
                ...entries,
                { name: added, type: "string", label: "", description: "", required: true },
              ],
              null,
            )
          }
        />
      </div>
    )
  }
  if (typeof type === "object" && "choice" in type) {
    return (
      <Field label={t("specs.choices")} help={t("specs.choicesHelp")}>
        {(ids) => (
          <ListField
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={type.choice}
            // A choice of nothing is not a type: its last value stays.
            onChange={(choice) => {
              if (choice.length > 0) onChange({ choice }, null)
            }}
          />
        )}
      </Field>
    )
  }
  return null
}

const NESTED = "flex min-w-0 flex-col gap-3 border-l-2 border-subtle pl-3"
