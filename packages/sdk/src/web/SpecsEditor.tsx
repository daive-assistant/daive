import { Plus, TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import {
  type FieldType,
  type InputSpec,
  type Issue,
  isFileType,
  isListType,
  isLiteral,
  isRecordType,
  isRequired,
  issueText,
  literal,
  nameChanges,
  type OutputSpec,
  type SpecOf,
  type SpecsKind,
  TYPE_LIMITS,
  type Value,
  valueIssues,
} from "../contracts/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import {
  Banner,
  Button,
  Field,
  type FieldDescriptor,
  Input,
  JsonField,
  ListField,
  SchemaFields,
  SegmentedControl,
  Select,
  Switch,
} from "../ui/index.ts"
import { FIELD_ROWS, FieldRow, NameField } from "./FieldRows.tsx"
import { inputFieldsOf } from "./inputFields.ts"
import { SdkWebMessages } from "./messages.ts"
import {
  type Entry,
  editSpec,
  entriesOf,
  fieldsIn,
  freeName,
  namesChanged,
  printSpecs,
  readSpecs,
  recordOf,
  saidBy,
  TYPE_KEYS,
  type TypeKey,
  typeKeyOf,
  typeOfKey,
} from "./specs.ts"
import { useTypeWords } from "./typeWords.ts"
import { useUnreadSchema } from "./unread.ts"

export interface SpecsEditorProps<K extends SpecsKind> {
  /** The inputs or the outputs of something. */
  readonly kind: K
  readonly specs: ReadonlyArray<SpecOf<K>>
  /**
   * What they become. `typing` names the text being typed (`0.label`), whose changes are
   * one for an undo; `null` for a change of its own. What follows a name (bindings, references)
   * is the caller's, by `nameChanges`.
   */
  readonly onChange: (specs: ReadonlyArray<SpecOf<K>>, typing: string | null) => void
  /**
   * Where a JSON Schema that does not read yet is kept: `<owner>:inputs`. The owner's page does
   * not save while there is one (`useUnreadProblem([place])`).
   */
  readonly place: string
  /** Their issues, at `<at>.<index>.<field>`. */
  readonly issues?: ReadonlyArray<Issue> | undefined
  /** Where they are in their document (default: `inputs` or `outputs`). */
  readonly at?: string | undefined
  /** Names Daive keeps for itself here. */
  readonly reserved?: ReadonlyArray<string> | undefined
  /** What a row says after its label (where its value comes from). */
  readonly noteOf?: ((spec: SpecOf<K>) => ReactNode) | undefined
  /** How a value is read elsewhere, by its path (`{{ input.person.city }}`); `null`: it is not. */
  readonly refOf?: ((path: ReadonlyArray<string>) => string | null) | undefined
  /** Said before one that is still read goes, and my yes asked; `null` when nothing reads it. */
  readonly stillRead?: ((name: string) => string | null) | undefined
  /** In place of « Add an input »: the page's own way to add one. */
  readonly add?: ReactNode
}

/**
 * The inputs or outputs a person defines, the same wherever they do: as fields (a row each, opened
 * on its settings, objects and lists of any depth), or as one JSON Schema written by hand. Both
 * edit the same specs, so going from one to the other loses nothing. What I write by hand is
 * taken once I leave it, whole: a property cut to be pasted elsewhere keeps what follows its name.
 * While it does not read it is kept as it is, its problems told by line, and changes nothing. It
 * waits for my answer when the specs changed from elsewhere since I started it, or when a name
 * that something still reads would go.
 */
export const SpecsEditor = <K extends SpecsKind>(props: SpecsEditorProps<K>) => {
  const t = useT(SdkWebMessages)
  const { kind, specs, place, onChange, reserved, stillRead } = props
  const [unread, setUnread] = useUnreadSchema(place)
  const [mode, setMode] = useState<"fields" | "json">("fields")
  /** Whether my text was not taken: as I left it, or as I asked for the fields. */
  const [held, setHeld] = useState<"left" | "refused" | null>(null)
  // A name twice would be one property: the JSON would lose the other.
  const twice = new Set(specs.map((one) => one.name)).size !== specs.length
  const shown = unread !== null || (mode === "json" && !twice) ? "json" : "fields"
  const said = saidBy(specs)
  const read = unread === null ? null : readSpecs(unread.text, kind, specs, reserved)
  /** What is lost by taking my text: the names that go though something reads them, with what. */
  const lost =
    read?._tag !== "Specs"
      ? []
      : nameChanges(specs, read.specs).removed.flatMap((name) => {
          const by = stillRead?.(name) ?? null
          return by === null ? [] : [{ name, by }]
        })
  const changed = unread !== null && unread.from !== said
  /** Takes what I wrote by hand, `anyway` past what it asks; `false` when it stays as it is. */
  const take = (anyway = false): boolean => {
    if (read === null) return true
    if (read._tag === "Problems") return false
    const same = saidBy(read.specs) === said
    if (!same && !anyway && (changed || lost.length > 0)) return false
    // Its place in the JSON, not the fields, is where I am.
    setMode("json")
    setUnread(null)
    setHeld(null)
    if (!same) onChange(read.specs, null)
    return true
  }
  const drop = (next: "fields" | "json") => {
    setUnread(null)
    setHeld(null)
    setMode(next)
  }
  // Left with the page before it was taken: taken as I come back to it.
  useEffect(() => {
    if (!take()) setHeld("left")
  }, [place])
  const notice =
    unread === null ? null : changed ? (
      <Banner
        tone="waiting"
        icon={TriangleAlert}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => drop("json")}>
              {t("specs.takeDraft")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                // From here on it is written over what the draft says now.
                if (lost.length === 0 && take(true)) return
                setUnread({ ...unread, from: said })
                setHeld("left")
              }}
            >
              {t("specs.keepMine")}
            </Button>
          </>
        }
      >
        {t("specs.changed", { names: namesChanged(unread.from, said).join(", ") })}
      </Banner>
    ) : read?._tag === "Problems" ? (
      <Banner
        tone={held === "refused" ? "danger" : "waiting"}
        icon={TriangleAlert}
        actions={
          <Button variant="secondary" size="sm" onClick={() => drop("fields")}>
            {t("specs.dropUnread")}
          </Button>
        }
      >
        {t("specs.unread")}
      </Banner>
    ) : held !== null && lost.length > 0 ? (
      <Banner
        tone="waiting"
        icon={TriangleAlert}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => drop("json")}>
              {t("specs.dropUnread")}
            </Button>
            <Button variant="danger" size="sm" onClick={() => take(true)}>
              {t("specs.takeAnyway")}
            </Button>
          </>
        }
      >
        <p>{t("specs.losing")}</p>
        <ul className="flex flex-col gap-1">
          {lost.map(({ name, by }) => (
            <li key={name}>
              <code className="font-mono text-mono-sm">{name}</code>: {by}
            </li>
          ))}
        </ul>
      </Banner>
    ) : null
  // Under the text, which does not move as I write; above it once going to the fields was refused.
  const placed =
    notice === null ? null : (
      <div role={held === "refused" || changed ? "alert" : undefined}>{notice}</div>
    )
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid={`specs-editor-${kind}`}>
      <div className="flex justify-end">
        <SegmentedControl
          aria-label={t("specs.mode")}
          size="sm"
          value={shown}
          onChange={(next) => {
            const taken = take()
            setHeld(taken ? null : "refused")
            if (taken) setMode(next)
          }}
          options={[
            { value: "fields", label: t("specs.mode.fields") },
            {
              value: "json",
              label: t("specs.mode.json"),
              ...(twice ? { disabled: true, hint: t("specs.modeTwice") } : {}),
            },
          ]}
        />
      </div>
      {shown === "json" ? (
        <>
          {held === "refused" ? placed : null}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it only hears its field being left */}
          <div
            onBlur={() => {
              if (!take()) setHeld((now) => now ?? "left")
            }}
            // Caught on its way down: the page's own shortcut then saves it with the rest.
            onKeyDownCapture={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s" && !take()) {
                setHeld((now) => now ?? "left")
              }
            }}
          >
            <SpecsJson
              {...props}
              unread={unread?.text ?? null}
              onUnread={(text) => {
                setMode("json")
                setHeld(null)
                setUnread(text === null ? null : { text, from: unread?.from ?? said })
              }}
            />
          </div>
          {held === "refused" ? null : placed}
        </>
      ) : (
        <SpecRows {...props} />
      )}
    </div>
  )
}

// ——— As JSON ———

const SpecsJson = <K extends SpecsKind>({
  kind,
  specs,
  issues = [],
  reserved,
  unread,
  onUnread,
}: SpecsEditorProps<K> & {
  /** What I wrote that was not taken yet; `null` when the text says what the specs are. */
  readonly unread: string | null
  readonly onUnread: (text: string | null) => void
}) => {
  const t = useT(SdkWebMessages)
  const said = saidBy(specs)
  /** The text as it is laid out, and the specs it says (`saidBy`); `null` for none. */
  const [laid, setLaid] = useState(() => ({ text: printSpecs(specs), of: said as string | null }))
  // Changed from elsewhere (undone, written by Claude): written again. Mine stays laid out as I did.
  if (unread === null && laid.of !== said) setLaid({ text: printSpecs(specs), of: said })
  const text = unread ?? laid.text
  const read = readSpecs(text, kind, specs, reserved)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-small text-secondary">{t("specs.jsonHelp")}</p>
      <JsonField
        aria-label={t(kind === "inputs" ? "specs.jsonLabel.inputs" : "specs.jsonLabel.outputs")}
        value={text}
        onChange={(next) => {
          const now = readSpecs(next, kind, specs, reserved)
          const of = now._tag === "Specs" ? saidBy(now.specs) : null
          setLaid({ text: next, of })
          // What the draft holds may not read either: laid out as it was, nothing is mine.
          onUnread(of === said || next === printSpecs(specs) ? null : next)
        }}
        problems={
          read._tag === "Specs"
            ? []
            : read.problems.map(({ line, issue }) => ({
                line,
                at: issue.at,
                words: <TextView text={issueText(issue)} />,
              }))
        }
        tidy={read._tag === "Specs" || !read.twice}
        fine={t("specs.jsonFine")}
        minLines={10}
      />
      <Problems issues={read._tag === "Specs" ? issues : []} className="" />
    </div>
  )
}

const Problems = ({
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

// ——— As fields ———

const SpecRows = <K extends SpecsKind>({
  kind,
  specs,
  onChange,
  issues = [],
  at = kind,
  reserved,
  noteOf,
  refOf,
  stillRead,
  add,
}: SpecsEditorProps<K>) => {
  const show = useText()
  const all = specs as ReadonlyArray<InputSpec | OutputSpec>
  const give = (next: ReadonlyArray<InputSpec | OutputSpec>, typing: string | null) =>
    onChange(next as ReadonlyArray<SpecOf<K>>, typing)
  const change = (index: number, next: InputSpec | OutputSpec, typing: string | null) =>
    give(
      all.map((one, i) => (i === index ? next : one)),
      typing,
    )
  return (
    <Entries
      kind={kind}
      entries={all.map((spec) => ({
        name: spec.name,
        type: spec.type,
        label: isLiteral(spec.label) ? spec.label.literal : show(spec.label),
        description:
          "description" in spec ? spec.description : spec.help === undefined ? "" : show(spec.help),
        required: isRequired(spec),
      }))}
      path={[]}
      reserved={reserved}
      refOf={refOf}
      stillRead={stillRead}
      place={(index) => `${at}.${index}`}
      issuesOf={(index) =>
        issues.filter(
          (issue) =>
            issue.at === `${at}.${index}` || issue.at?.startsWith(`${at}.${index}.`) === true,
        )
      }
      note={(index) => {
        const spec = specs[index]
        return spec === undefined ? null : noteOf?.(spec)
      }}
      extra={(index) => {
        const spec = all[index]
        return kind !== "inputs" || spec === undefined || "description" in spec ? null : (
          <DefaultField
            key={JSON.stringify(spec.type)}
            spec={spec}
            onChange={(value) => {
              const { default: _default, ...rest } = spec
              const next: InputSpec = value === undefined ? rest : { ...rest, default: value }
              change(index, next, `${index}.default`)
            }}
          />
        )
      }}
      onEdit={(index, edit, typing) => {
        const spec = all[index]
        if (spec !== undefined) {
          change(index, editSpec(spec, edit), typing === null ? null : `${index}.${typing}`)
        }
      }}
      onRemove={(index) =>
        give(
          all.filter((_, i) => i !== index),
          null,
        )
      }
      onAdd={(name) => {
        const base = { name, type: "string", label: literal(name) } as const
        give([...all, kind === "outputs" ? { ...base, description: "" } : base], null)
      }}
      add={add}
    />
  )
}

interface EntriesProps {
  /** Whose rows: the inputs, the outputs, or the fields of an object in one. */
  readonly kind: SpecsKind | "field"
  readonly entries: ReadonlyArray<Entry>
  /** The names that lead to them from the input or output that holds them. */
  readonly path: ReadonlyArray<string>
  /** How deep their types are, lists counted (`TYPE_LIMITS.depth`). */
  readonly depth?: number
  /** Whether one more field may be added: its input or output has room for it. */
  readonly full?: boolean
  readonly reserved?: ReadonlyArray<string> | undefined
  readonly refOf?: SpecsEditorProps<SpecsKind>["refOf"]
  readonly stillRead?: ((name: string) => string | null) | undefined
  readonly place?: (index: number) => string
  readonly issuesOf?: (index: number) => ReadonlyArray<Issue>
  readonly note?: (index: number) => ReactNode
  readonly extra?: (index: number) => ReactNode
  readonly onEdit: (index: number, edit: Partial<Entry>, typing: string | null) => void
  readonly onRemove: (index: number) => void
  readonly onAdd: (name: string) => void
  readonly add?: ReactNode
}

/** The rows of the inputs, of the outputs, or of an object's fields. */
const Entries = ({
  kind,
  entries,
  path,
  depth = 0,
  full = false,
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
}: EntriesProps) => {
  const t = useT(SdkWebMessages)
  const typeWords = useTypeWords()
  const [open, setOpen] = useState<number | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const adding = useRef<HTMLSpanElement | null>(null)
  const names = entries.map((one) => one.name)
  const parent = path.at(-1)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {entries.length === 0 ? (
        <p className="text-small text-tertiary">
          {t(kind === "field" ? "specs.noFields" : "specs.none")}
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
                    onChange={(next) => onEdit(index, { type: next }, null)}
                  />
                </div>
                <TypeDetails
                  type={type}
                  name={name}
                  path={here}
                  depth={depth}
                  room={TYPE_LIMITS.fields - fieldsIn(type)}
                  full={full}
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

/** The type of a field or of an item. An object or a list is not offered where nothing could be in it. */
const TypeSelect = ({
  label,
  type,
  depth,
  onChange,
}: {
  readonly label: string
  readonly type: FieldType
  readonly depth: number
  readonly onChange: (type: FieldType) => void
}) => {
  const t = useT(SdkWebMessages)
  const typeWords = useTypeWords()
  const key = typeKeyOf(type)
  const offered = TYPE_KEYS.filter(
    (one) => depth < TYPE_LIMITS.depth || (one !== "record" && one !== "list") || one === key,
  )
  return (
    <Field label={label}>
      {(ids) => (
        <Select<TypeKey | "target" | "file">
          id={ids.id}
          aria-describedby={ids.describedBy}
          size="sm"
          value={key}
          options={[
            ...offered.map((one) => ({ value: one, label: t(`type.${one}`) })),
            // Written in the JSON, or by a template: it stays until another one is chosen.
            ...(key === "target" || key === "file" ? [{ value: key, label: typeWords(type) }] : []),
          ]}
          onChange={(next) => {
            if (next === key || next === "target" || next === "file") return
            onChange(typeOfKey(next, [t("specs.first"), t("specs.second")]))
          }}
        />
      )}
    </Field>
  )
}

/** What a type is made of: the values of a choice, the items of a list, the fields of an object. */
const TypeDetails = ({
  type,
  name,
  path,
  room,
  full,
  depth,
  refOf,
  onChange,
}: {
  readonly type: FieldType
  /** Whose type it is, in words. */
  readonly name: string
  readonly path: ReadonlyArray<string>
  readonly room: number
  readonly full: boolean
  readonly depth: number
  readonly refOf?: SpecsEditorProps<SpecsKind>["refOf"]
  readonly onChange: (type: FieldType, typing: string | null) => void
}): ReactNode => {
  const t = useT(SdkWebMessages)
  if (isListType(type)) {
    return (
      <div className={NESTED}>
        <TypeSelect
          label={t("specs.itemType")}
          type={type.list}
          depth={depth + 1}
          onChange={(list) => onChange({ ...type, list }, null)}
        />
        <TypeDetails
          type={type.list}
          name={t("specs.itemOf", { name })}
          path={path}
          room={room}
          full={full}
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
          full={full || room <= 0}
          refOf={refOf}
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

/** The option that takes the default away: a value typed is trimmed, so none is called so. */
const NONE = " "

/** The value an input takes when nothing gives one, in the control of its type. */
const DefaultField = ({
  spec,
  onChange,
}: {
  readonly spec: InputSpec
  readonly onChange: (value: Value | undefined) => void
}) => {
  const t = useT(SdkWebMessages)
  const { type, default: value } = spec
  const base = {
    name: "default",
    label: t("specs.default"),
    required: false,
  } as const
  const field = inputFieldsOf([{ ...spec, name: "default" }])[0]
  // A target is named once the launch knows it, a file is given whole.
  const named = isListType(type) ? type.list : type
  if (
    field === undefined ||
    isFileType(named) ||
    (typeof named === "object" && "target" in named)
  ) {
    return null
  }
  // A yes or no has a third state here: no default.
  const yesNo = type === "boolean"
  const none = { value: NONE, label: t("specs.defaultNone") }
  const { help: _help, ...control } = field
  const drawn: FieldDescriptor = yesNo
    ? {
        ...base,
        kind: "select",
        options: [
          none,
          { value: "yes", label: t("specs.yes") },
          { value: "no", label: t("specs.no") },
        ],
      }
    : control.kind === "select"
      ? { ...control, ...base, options: [none, ...control.options] }
      : { ...control, ...base }
  const issues = value === undefined ? [] : valueIssues(type, value)
  const held = yesNo
    ? value === true
      ? "yes"
      : value === false
        ? "no"
        : NONE
    : (value ?? undefined)
  return (
    <SchemaFields
      fields={[drawn]}
      values={{ default: drawn.kind === "select" ? (held ?? NONE) : held }}
      issues={Object.fromEntries(
        issues.map((issue) => [
          issue.at === undefined ? "default" : `default.${issue.at}`,
          <TextView key={issue.at} text={issueText(issue)} />,
        ]),
      )}
      onChange={(_name, next) => {
        const empty =
          next === null ||
          next === undefined ||
          next === "" ||
          next === NONE ||
          (Array.isArray(next) && next.length === 0)
        onChange(empty ? undefined : yesNo ? next === "yes" : (next as Value))
      }}
    />
  )
}
