// The JSON Schema of a field type, and back. Daive reads a bounded subset (JSON Schema 2020-12):
//
// - `type`: `string`, `number`, `integer`, `boolean`, `array` (with `items`) or `object` (with
//   `properties` and `required`), one per schema;
// - `enum` of texts: a choice;
// - `format` of a string: `uri`, `date`, `date-time`, and Daive's own `multiline`, `markdown`,
//   `branch`, `path`; `file` for an object that is a file given whole;
// - `x-daive-target` of an object: a target of that kind, or an item of the schema of that name;
// - `title` and `description` of a property and of `items`;
// - `x-daive-schema` of a choice, an array or an object: the schema of the catalog it refers to, and
//   `x-daive-seen` beside it: the schema as it was when what uses it was last checked against it.
//
// Everything else is a problem at its place, never dropped: a schema that reads says all it said.

import {
  type FieldAbout,
  type FieldModel as FieldType,
  isListType,
  isRecordType,
} from "./FieldShape.ts"
import { type Issue, issueOf } from "./Issue.ts"
import { SchemaMessages } from "./schemaMessages.ts"
import type { Value } from "./Value.ts"

/** A JSON Schema, as JSON. */
export type JsonSchema = { readonly [key: string]: Value }

/** Caps of a type written as a JSON Schema: how deep its fields go, how many there are in all. */
export const TYPE_LIMITS = { depth: 8, fields: 200 } as const

/** The word of a schema that says its value is a target of this kind, or an item of this schema. */
export const TARGET_WORD = "x-daive-target"

/** The word of a schema that says which schema of the catalog it refers to (`namedSchemas.ts`). */
export const NAMED_WORD = "x-daive-schema"

/** The word beside it that says the shape it was last checked against, once the schema changed. */
export const SEEN_WORD = "x-daive-seen"

const FORMATS = {
  uri: "url",
  date: "date",
  "date-time": "datetime",
  multiline: "text",
  markdown: "markdown",
  branch: "branch",
  path: "path",
} as const satisfies { readonly [format: string]: FieldType }

const TYPES = ["string", "number", "integer", "boolean", "array", "object"] as const
type SchemaTypeWord = (typeof TYPES)[number]

const WORDS: Readonly<Record<SchemaTypeWord, ReadonlyArray<string>>> = {
  string: ["enum", "format", NAMED_WORD, SEEN_WORD],
  number: [],
  integer: [],
  boolean: [],
  array: ["items", NAMED_WORD, SEEN_WORD],
  object: [
    "properties",
    "required",
    "additionalProperties",
    "format",
    TARGET_WORD,
    NAMED_WORD,
    SEEN_WORD,
  ],
}

const REFERENCES = ["$ref", "$dynamicRef", "$defs", "definitions"]

/** Whether `value` is a JSON object (not an array, not `null`). */
export const isJsonObject = (
  value: Value | undefined,
): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const scalarSchemaOf = (type: Exclude<FieldType, { list: unknown } | { record: unknown }>) => {
  if (typeof type === "object") {
    return "choice" in type
      ? { type: "string", enum: [...type.choice], ...namedSchemaOf(type) }
      : { type: "object", [TARGET_WORD]: type.target }
  }
  if (type === "number" || type === "integer" || type === "boolean") return { type }
  if (type === "string") return { type: "string" }
  if (type === "file") return { type: "object", format: "file" }
  const format = Object.entries(FORMATS).find(([, one]) => one === type)?.[0] ?? type
  return { type: "string", format }
}

const namedSchemaOf = ({
  named,
  seen,
}: {
  readonly named?: string
  readonly seen?: FieldType
}): JsonSchema =>
  named === undefined
    ? {}
    : { [NAMED_WORD]: named, ...(seen === undefined ? {} : { [SEEN_WORD]: schemaOfType(seen) }) }

const aboutSchemaOf = (about: FieldAbout | undefined): JsonSchema => ({
  ...(about?.label === undefined ? {} : { title: about.label }),
  ...(about?.description === undefined ? {} : { description: about.description }),
})

/** The JSON Schema of a type. */
export const schemaOfType = (type: FieldType): JsonSchema => {
  if (isListType(type)) {
    return {
      type: "array",
      items: { ...schemaOfType(type.list), ...aboutSchemaOf(type.item) },
      ...namedSchemaOf(type),
    }
  }
  if (!isRecordType(type)) return scalarSchemaOf(type)
  return {
    type: "object",
    properties: Object.fromEntries(
      Object.entries(type.record).map(([name, field]) => [
        name,
        {
          ...schemaOfType(field),
          ...aboutSchemaOf(Object.hasOwn(type.about ?? {}, name) ? type.about?.[name] : undefined),
        },
      ]),
    ),
    ...(type.required === undefined ? {} : { required: [...type.required] }),
    ...namedSchemaOf(type),
  }
}

/** Reads one schema of a document, its problems gathered with their places. */
export interface SchemaReader {
  readonly problems: ReadonlyArray<Issue>
  /**
   * The type a schema at `at` says, or `null` with its problems. `own` are the words its caller
   * reads itself.
   */
  readonly type: (
    json: Value | undefined,
    at: string,
    own?: ReadonlyArray<string>,
  ) => FieldType | null
  /** The names `required` holds at `at`, checked against the names there are. */
  readonly required: (
    json: JsonSchema,
    names: ReadonlyArray<string>,
    at: string,
  ) => ReadonlyArray<string>
  /** A problem at `at`. */
  readonly tell: (issue: Issue) => void
}

/** The place of `word` in the schema at `at`. */
export const placeOf = (at: string, word: string): string => (at === "" ? word : `${at}.${word}`)

export const schemaReader = (): SchemaReader => {
  const problems: Array<Issue> = []
  let fields = 0

  const tell = (issue: Issue): void => {
    problems.push(issue)
  }

  /** Every word the schema holds that `known` does not name. */
  const tellUnknown = (
    json: JsonSchema,
    word: SchemaTypeWord | null,
    at: string,
    own: string[],
  ) => {
    const known = ["type", ...own, ...(word === null ? [] : WORDS[word])]
    for (const key of Object.keys(json)) {
      if (known.includes(key)) continue
      const place = placeOf(at, key)
      if (REFERENCES.includes(key)) {
        tell(issueOf(SchemaMessages.text("reference", { word: key }), place))
      } else if (key === "default") {
        tell(issueOf(SchemaMessages.text("nestedDefault"), place))
      } else if (word !== null && Object.values(WORDS).some((words) => words.includes(key))) {
        tell(issueOf(SchemaMessages.text("keywordElsewhere", { word: key, type: word }), place))
      } else {
        tell(issueOf(SchemaMessages.text("keyword", { word: key }), place))
      }
    }
  }

  const aboutOf = (json: JsonSchema, at: string): FieldAbout | null => {
    const about: { label?: string; description?: string } = {}
    for (const [word, key] of [
      ["title", "label"],
      ["description", "description"],
    ] as const) {
      const said = json[word]
      if (said === undefined) continue
      if (typeof said === "string") about[key] = said
      else tell(issueOf(SchemaMessages.text("text", { word }), placeOf(at, word)))
    }
    return Object.keys(about).length === 0 ? null : about
  }

  const required: SchemaReader["required"] = (json, names, at) => {
    const said = json.required
    if (said === undefined) return []
    const place = placeOf(at, "required")
    if (!Array.isArray(said) || !said.every((one) => typeof one === "string")) {
      tell(issueOf(SchemaMessages.text("required"), place))
      return []
    }
    for (const [index, name] of said.entries()) {
      if (!names.includes(name)) {
        tell(issueOf(SchemaMessages.text("requiredUnknown", { name }), `${place}.${index}`))
      }
    }
    return [...new Set<string>(said)]
  }

  const choiceOf = (json: JsonSchema, at: string): FieldType | null => {
    if (json.format !== undefined) {
      tell(issueOf(SchemaMessages.text("choiceFormat"), placeOf(at, "format")))
      return null
    }
    const values = json.enum
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      !values.every((one) => typeof one === "string") ||
      new Set(values).size !== values.length
    ) {
      tell(issueOf(SchemaMessages.text("choices"), placeOf(at, "enum")))
      return null
    }
    return { choice: values }
  }

  const stringOf = (json: JsonSchema, at: string): FieldType | null => {
    if (json.enum !== undefined) return choiceOf(json, at)
    const format = json.format
    if (format === undefined) return "string"
    if (typeof format === "string" && Object.hasOwn(FORMATS, format)) {
      return FORMATS[format as keyof typeof FORMATS]
    }
    const formats = Object.keys(FORMATS).join(", ")
    tell(issueOf(SchemaMessages.text("format", { formats }), placeOf(at, "format")))
    return null
  }

  const recordOf = (json: JsonSchema, at: string, depth: number): FieldType | null => {
    const properties = json.properties ?? {}
    const place = placeOf(at, "properties")
    if (!isJsonObject(properties)) {
      tell(issueOf(SchemaMessages.text("properties"), place))
      return null
    }
    const extra = json.additionalProperties
    if (extra !== undefined && extra !== true) {
      tell(issueOf(SchemaMessages.text("closed"), placeOf(at, "additionalProperties")))
    }
    const record: Array<[string, FieldType]> = []
    const about: Array<[string, FieldAbout]> = []
    for (const [name, one] of Object.entries(properties)) {
      const here = `${place}.${name}`
      if (name === "" || name === "__proto__") {
        tell(issueOf(SchemaMessages.text("propertyName"), here))
        continue
      }
      const field = typeAt(one, here, depth + 1, ["title", "description"])
      if (field === null) continue
      record.push([name, field])
      const said = aboutOf(one as JsonSchema, here)
      if (said !== null) about.push([name, said])
    }
    const names = required(json, Object.keys(properties), at)
    return {
      record: Object.fromEntries(record),
      ...(json.required === undefined ? {} : { required: names }),
      ...(about.length === 0 ? {} : { about: Object.fromEntries(about) }),
    }
  }

  const objectOf = (json: JsonSchema, at: string, depth: number): FieldType | null => {
    const special = json.format !== undefined ? "format" : TARGET_WORD
    if (json[special] === undefined) return recordOf(json, at, depth)
    for (const word of WORDS.object) {
      if (word !== special && json[word] !== undefined) {
        tell(issueOf(SchemaMessages.text("keyword", { word }), placeOf(at, word)))
      }
    }
    if (special === "format") {
      if (json.format === "file") return "file"
      tell(issueOf(SchemaMessages.text("format", { formats: "file" }), placeOf(at, "format")))
      return null
    }
    const target = json[TARGET_WORD]
    if (typeof target === "string" && target !== "") return { target }
    tell(issueOf(SchemaMessages.text("target"), placeOf(at, TARGET_WORD)))
    return null
  }

  const listOf = (json: JsonSchema, at: string, depth: number): FieldType | null => {
    const place = placeOf(at, "items")
    if (json.items === undefined) {
      tell(issueOf(SchemaMessages.text("items"), at))
      return null
    }
    const list = typeAt(json.items, place, depth + 1, ["title", "description"])
    if (list === null) return null
    const item = aboutOf(json.items as JsonSchema, place)
    return item === null ? { list } : { list, item }
  }

  /** `type` with the schema it refers to, when it says one. */
  const namedOf = (json: JsonSchema, type: FieldType | null, at: string): FieldType | null => {
    const named = json[NAMED_WORD]
    if (named === undefined || type === null) {
      if (json[SEEN_WORD] !== undefined && type !== null) {
        tell(issueOf(SchemaMessages.text("seen", { word: NAMED_WORD }), placeOf(at, SEEN_WORD)))
      }
      return type
    }
    const place = placeOf(at, NAMED_WORD)
    if (typeof named !== "string" || named.trim() === "") {
      tell(issueOf(SchemaMessages.text("named"), place))
      return null
    }
    if (typeof type === "string" || "target" in type) {
      // An object's special forms told it already, as any other word they do not take.
      if (type !== "file" && typeof type === "string") {
        tell(issueOf(SchemaMessages.text("namedElsewhere"), place))
      }
      return null
    }
    if (json[SEEN_WORD] === undefined) return { ...type, named }
    const seen = typeOfSchema(json[SEEN_WORD])
    if (seen._tag === "Type") return { ...type, named, seen: seen.type }
    for (const issue of seen.problems) {
      const inside = placeOf(at, SEEN_WORD)
      tell({ ...issue, at: issue.at === undefined ? inside : placeOf(inside, issue.at) })
    }
    return null
  }

  const typeAt = (
    json: Value | undefined,
    at: string,
    depth: number,
    own: ReadonlyArray<string>,
  ): FieldType | null => {
    fields++
    if (fields === TYPE_LIMITS.fields + 1) {
      tell(issueOf(SchemaMessages.text("tooMany", { max: TYPE_LIMITS.fields }), at))
    }
    if (fields > TYPE_LIMITS.fields) return null
    if (depth > TYPE_LIMITS.depth) {
      tell(issueOf(SchemaMessages.text("tooDeep", { max: TYPE_LIMITS.depth }), at))
      return null
    }
    if (!isJsonObject(json)) {
      tell(issueOf(SchemaMessages.text("notSchema"), at))
      return null
    }
    const said = json.type ?? (json.enum === undefined ? undefined : "string")
    const word = TYPES.find((one) => one === said) ?? null
    tellUnknown(json, word, at, [...own])
    if (word === null) {
      if (said === undefined) tell(issueOf(SchemaMessages.text("typeMissing"), at))
      else if (Array.isArray(said)) {
        tell(issueOf(SchemaMessages.text("typeMany"), placeOf(at, "type")))
      } else {
        const types = TYPES.join(", ")
        tell(issueOf(SchemaMessages.text("typeUnknown", { types }), placeOf(at, "type")))
      }
      return null
    }
    switch (word) {
      case "string":
        return namedOf(json, stringOf(json, at), at)
      case "array":
        return namedOf(json, listOf(json, at, depth), at)
      case "object":
        return namedOf(json, objectOf(json, at, depth), at)
      default:
        return word
    }
  }

  return {
    problems,
    tell,
    required,
    type: (json, at, own = []) => {
      // Each type has its own room, as in a file and in the editor's fields.
      fields = 0
      return typeAt(json, at, 0, own)
    },
  }
}

/** What a JSON Schema says: a type, or its problems, each at its place in it (`items.type`). */
export type TypeRead =
  | { readonly _tag: "Type"; readonly type: FieldType }
  | { readonly _tag: "Problems"; readonly problems: readonly [Issue, ...ReadonlyArray<Issue>] }

/** The type a JSON Schema says. A schema that holds what Daive does not read is no type. */
export const typeOfSchema = (json: Value): TypeRead => {
  const reader = schemaReader()
  const type = reader.type(json, "")
  const [first, ...others] = reader.problems
  if (first !== undefined) return { _tag: "Problems", problems: [first, ...others] }
  return type === null
    ? { _tag: "Problems", problems: [issueOf(SchemaMessages.text("notSchema"))] }
    : { _tag: "Type", type }
}
