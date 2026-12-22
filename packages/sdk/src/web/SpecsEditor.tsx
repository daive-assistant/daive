import type { ReactNode } from "react"
import {
  type InputSpec,
  type Issue,
  isFileType,
  isListType,
  isLiteral,
  isRequired,
  issueText,
  literal,
  nameChanges,
  type OutputSpec,
  type SpecOf,
  type SpecsKind,
  type Value,
  valueIssues,
} from "../contracts/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import { type FieldDescriptor, SchemaFields } from "../ui/index.ts"
import { inputFieldsOf } from "./inputFields.ts"
import { SdkWebMessages } from "./messages.ts"
import { SchemaByHand } from "./SchemaByHand.tsx"
import { editSpec, namesChanged, printSpecs, readSpecs, saidBy } from "./specs.ts"
import { Entries } from "./TypeFields.tsx"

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
  const { kind, specs, place, onChange, reserved, stillRead, issues } = props
  return (
    <SchemaByHand
      place={place}
      testId={`specs-editor-${kind}`}
      said={saidBy(specs)}
      printed={printSpecs(specs)}
      // A name twice would be one property: the JSON would lose the other.
      refusal={
        new Set(specs.map((one) => one.name)).size === specs.length ? null : t("specs.modeTwice")
      }
      read={(text) => {
        const read = readSpecs(text, kind, specs, reserved)
        if (read._tag === "Problems") return read
        return {
          _tag: "Read",
          said: saidBy(read.specs),
          lost: () =>
            nameChanges(specs, read.specs).removed.flatMap((name) => {
              const by = stillRead?.(name) ?? null
              return by === null ? [] : [{ name, by }]
            }),
          take: () => onChange(read.specs, null),
        }
      }}
      changed={(from, to) => namesChanged(from, to).join(", ")}
      label={t(kind === "inputs" ? "specs.jsonLabel.inputs" : "specs.jsonLabel.outputs")}
      help={t("specs.jsonHelp")}
      issues={issues}
    >
      <SpecRows {...props} />
    </SchemaByHand>
  )
}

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
