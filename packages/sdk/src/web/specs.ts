// The inputs and outputs a person defines, as `SpecsEditor` edits them: each edit is a pure
// function from specs, or from a type, to the next.

import {
  type FieldAbout,
  type FieldType,
  type InputSpec,
  type Issue,
  isListType,
  isLiteral,
  isRecordType,
  isRequiredField,
  issueOf,
  isTextType,
  literal,
  type OutputSpec,
  type RecordType,
  readJsonText,
  SchemaMessages,
  type SpecOf,
  type SpecsKind,
  schemaOfSpecs,
  schemaOfType,
  specsOfSchema,
  type TypeRead,
  typeOfSchema,
  type Value,
  valueIssues,
} from "../contracts/index.ts"
import { SdkWebMessages } from "./messages.ts"

// ——— Names ———

/** What I type as the name of an input or output: lower case, digits and `_`, a letter first, 40 at most. */
export const typedName = (typed: string): string =>
  typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40)

export type NameProblem = "empty" | "taken" | "reserved"

/** Why `name` cannot name an input or output among `others`; `null` when it can. */
export const nameProblem = (
  name: string,
  others: ReadonlyArray<string>,
  reserved: ReadonlyArray<string> = [],
): NameProblem | null => {
  if (name.trim() === "") return "empty"
  if (name.startsWith("daive_") || name === "__proto__" || reserved.includes(name)) {
    return "reserved"
  }
  return others.includes(name) ? "taken" : null
}

/** A name free among `taken`, made from `base`: `input`, `input_2`… */
export const freeName = (taken: ReadonlyArray<string>, base: string): string => {
  let name = base
  for (let count = 2; taken.includes(name); count += 1) name = `${base}_${count}`
  return name
}

// ——— Types ———

/** The types a field is given here. A target or a file stays as it is, and is written as JSON. */
export const TYPE_KEYS = [
  "string",
  "text",
  "markdown",
  "number",
  "integer",
  "boolean",
  "choice",
  "date",
  "datetime",
  "url",
  "branch",
  "path",
  "record",
  "list",
] as const
export type TypeKey = (typeof TYPE_KEYS)[number]

/** The type as its choice says it. */
export const typeKeyOf = (type: FieldType): TypeKey | "target" | "file" => {
  if (typeof type === "string") return type
  if ("choice" in type) return "choice"
  if ("target" in type) return "target"
  return isListType(type) ? "list" : "record"
}

/** The type a choice starts with; a choice begins with two values, to write over. */
export const typeOfKey = (key: TypeKey, first: ReadonlyArray<string>): FieldType => {
  switch (key) {
    case "choice":
      return { choice: [...first] }
    case "list":
      return { list: "string" }
    case "record":
      return { record: {} }
    default:
      return key
  }
}

/** How many levels of objects and lists are in a type, itself not counted (`TYPE_LIMITS.depth`). */
export const depthOf = (type: FieldType): number =>
  isListType(type)
    ? 1 + depthOf(type.list)
    : isRecordType(type)
      ? Object.values(type.record).reduce((deepest, one) => Math.max(deepest, 1 + depthOf(one)), 0)
      : 0

/** How many fields and items a type describes, itself included. */
export const fieldsIn = (type: FieldType): number => {
  if (isListType(type)) return 1 + fieldsIn(type.list)
  if (!isRecordType(type)) return 1
  return Object.values(type.record).reduce((sum, field) => sum + fieldsIn(field), 1)
}

/**
 * `spec` made of `type`: its default stays when it is a value of that type, the labels of its
 * choices when it still has them.
 */
export const withType = <S extends InputSpec | OutputSpec>(spec: S, type: FieldType): S => {
  const {
    default: value,
    choiceLabels,
    multiline,
    ...rest
  } = spec as S & Pick<InputSpec, "default" | "choiceLabels" | "multiline">
  const choices = typeof type === "object" && "choice" in type ? type.choice : []
  const labels = Object.entries(choiceLabels ?? {}).filter(([choice]) => choices.includes(choice))
  return {
    ...rest,
    type,
    ...(value === undefined || value === null || valueIssues(type, value).length > 0
      ? {}
      : { default: value }),
    ...(multiline === undefined || !isTextType(type) ? {} : { multiline }),
    ...(labels.length === 0 ? {} : { choiceLabels: Object.fromEntries(labels) }),
  } as unknown as S
}

// ——— Entries ———

/** What a row edits: an input, an output, or a field of an object, alike. */
export interface Entry {
  readonly name: string
  readonly type: FieldType
  readonly label: string
  readonly description: string
  readonly required: boolean
}

/** `spec` with what a row changed of it. A label never changed follows the name. */
export const editSpec = <S extends InputSpec | OutputSpec>(spec: S, edit: Partial<Entry>): S => {
  let next = edit.type === undefined ? spec : withType(spec, edit.type)
  if (edit.name !== undefined) {
    const follows = isLiteral(spec.label) && spec.label.literal === spec.name
    next = { ...next, name: edit.name, ...(follows ? { label: literal(edit.name) } : {}) }
  }
  if (edit.label !== undefined) next = { ...next, label: literal(edit.label) }
  if (edit.required !== undefined) {
    const { required: _required, ...rest } = next
    next = (edit.required ? rest : { ...rest, required: false }) as S
  }
  if (edit.description !== undefined) {
    if ("description" in spec) return { ...next, description: edit.description }
    const { help: _help, ...rest } = next as InputSpec
    next = (edit.description === ""
      ? rest
      : { ...rest, help: literal(edit.description) }) as unknown as S
  }
  return next
}

/** The fields of an object, a row each. */
export const entriesOf = (type: RecordType): ReadonlyArray<Entry> =>
  Object.entries(type.record).map(([name, field]) => {
    const about = Object.hasOwn(type.about ?? {}, name) ? type.about?.[name] : undefined
    return {
      name,
      type: field,
      label: about?.label ?? "",
      description: about?.description ?? "",
      required: isRequiredField(type, name),
    }
  })

/** The object whose fields are `entries`. */
export const recordOf = (entries: ReadonlyArray<Entry>): RecordType => {
  const required = entries.filter((one) => one.required).map((one) => one.name)
  const about = entries.flatMap(
    ({ name, label, description }): Array<[string, FieldAbout]> =>
      label === "" && description === ""
        ? []
        : [
            [
              name,
              {
                ...(label === "" ? {} : { label }),
                ...(description === "" ? {} : { description }),
              },
            ],
          ],
  )
  return {
    record: Object.fromEntries(entries.map((one) => [one.name, one.type])),
    ...(required.length === 0 ? {} : { required }),
    ...(about.length === 0 ? {} : { about: Object.fromEntries(about) }),
  }
}

// ——— The JSON ———

/** The JSON Schema of `specs` as the editor shows it. */
export const printSpecs = (specs: ReadonlyArray<InputSpec | OutputSpec>): string =>
  JSON.stringify(schemaOfSpecs(specs), null, 2)

/** What `specs` say, to compare: their JSON Schema in its order, a reorder being a change. */
export const saidBy = (specs: ReadonlyArray<InputSpec | OutputSpec>): string =>
  JSON.stringify(schemaOfSpecs(specs))

/** The names of the specs that differ between two `saidBy`, one added or gone included. */
export const namesChanged = (from: string, to: string): ReadonlyArray<string> => {
  const read = (said: string): ReadonlyMap<string, string> => {
    const { properties, required } = JSON.parse(said) as {
      readonly properties: Readonly<Record<string, unknown>>
      readonly required: ReadonlyArray<string>
    }
    return new Map(
      Object.entries(properties).map(([name, one]) => [
        name,
        JSON.stringify([one, required.includes(name)]),
      ]),
    )
  }
  const [before, now] = [read(from), read(to)]
  return [...new Set([...before.keys(), ...now.keys()])].filter(
    (name) => before.get(name) !== now.get(name),
  )
}

/** What a text of JSON Schema says, or its problems by line. */
export type SpecsText<K extends SpecsKind> =
  | { readonly _tag: "Specs"; readonly specs: ReadonlyArray<SpecOf<K>> }
  | HandProblems

/** What is wrong in a JSON written by hand, by line. */
export interface HandProblems {
  readonly _tag: "Problems"
  readonly problems: ReadonlyArray<{ readonly line: number; readonly issue: Issue }>
  /** Laying it out would lose a name written twice. */
  readonly twice: boolean
}

/** The JSON Schema of a type as the editor shows it. */
export const printType = (type: FieldType): string => JSON.stringify(schemaOfType(type), null, 2)

/** What a text of JSON says, each problem with its line; `read` says what its value is. */
const readText = <A>(
  text: string,
  read: (
    value: Value,
  ) => A | { readonly _tag: "Problems"; readonly problems: ReadonlyArray<Issue> },
): Exclude<A, { readonly _tag: "Problems" }> | HandProblems => {
  const json = readJsonText(text)
  if (json._tag === "NotJson") {
    const { line, column } = json
    const issue = issueOf(SchemaMessages.text("notJson", { line, column }))
    return { _tag: "Problems", problems: [{ line, issue }], twice: false }
  }
  if (json._tag === "Twice") {
    const issue = issueOf(SchemaMessages.text("twice", { name: json.name }))
    return { _tag: "Problems", problems: [{ line: json.line, issue }], twice: true }
  }
  const said = read(json.value)
  if (typeof said === "object" && said !== null && "_tag" in said && said._tag === "Problems") {
    const { problems } = said as { readonly problems: ReadonlyArray<Issue> }
    return {
      _tag: "Problems",
      problems: problems.map((issue) => ({ line: json.lineOf(issue.at ?? ""), issue })),
      twice: false,
    }
  }
  return said as Exclude<A, { readonly _tag: "Problems" }>
}

/** Reads the JSON Schema of one type, written by hand. */
export const readType = (text: string): Extract<TypeRead, { _tag: "Type" }> | HandProblems =>
  readText(text, typeOfSchema)

/** Reads a value written by hand as JSON, and what is wrong in it for `type`. */
export const readValue = (
  text: string,
  type: FieldType,
): { readonly _tag: "Value"; readonly value: Value } | HandProblems =>
  readText(text, (value) => {
    const problems = value === null ? [] : valueIssues(type, value)
    return problems.length === 0
      ? { _tag: "Value" as const, value }
      : { _tag: "Problems" as const, problems }
  })

/** Reads what I wrote by hand; `before` as in `specsOfSchema`; no name of `reserved` is taken. */
export const readSpecs = <K extends SpecsKind>(
  text: string,
  kind: K,
  before: ReadonlyArray<SpecOf<K>>,
  reserved: ReadonlyArray<string> = [],
): SpecsText<K> =>
  readText(text, (value) => {
    const read = specsOfSchema(value, kind, before)
    if (read._tag === "Problems") return read
    const problems = read.specs.flatMap(({ name }) =>
      nameProblem(name, [], reserved) === "reserved"
        ? [issueOf(SdkWebMessages.text("specs.name.reserved"), `properties.${name}`)]
        : [],
    )
    return problems.length === 0 ? read : { _tag: "Problems" as const, problems }
  })
