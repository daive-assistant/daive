import { Schema } from "effect"

/**
 * A field type is plain JSON so that a person, or Claude, can write it by hand in a `script.json`
 * or an agent document: `"number"`, `{ "choice": ["small", "large"] }`, `{ "list": "markdown" }`,
 * `{ "target": "forge.merge_request" }`.
 *
 * - `string`: one line. `text`: several lines. `markdown`: several lines, rendered.
 * - `url`: http(s) only. `branch`: a git branch name. `path`: an absolute or relative file path.
 * - `date`: ISO-8601, `2026-12-11` or `2026-12-11T10:42:00Z`.
 * - `file`: a file given whole, `{ name, mediaType, base64 }` (`FileValue`), at most
 *   `FILE_LIMITS.bytes`: what an operation may attach (a feedback's recording on the issue it
 *   creates). Only an operation's input takes it: no field of a target, no output, no list of files.
 * - `{ choice }`: one of the strings. `{ target }`: a target of that kind (`"*"`: any kind), as a
 *   `LabelledRef`.
 * - `{ list }`: a list of one scalar type, or of one record type (no list of lists).
 * - `{ record, required? }`: an object of named fields, each a scalar type or a list of one
 *   (`{ "record": { "file": "path", "line": "number", "tags": { "list": "string" } },
 *   "required": ["file"] }`). One level only: no record in a record. A field not in `required`
 *   may be missing or `null`; a value may hold more fields than its type names.
 */
export const TEXT_TYPES = ["string", "text", "markdown", "url", "branch", "path"] as const
export type TextType = (typeof TEXT_TYPES)[number]

export const ScalarType = Schema.Union([
  Schema.Literals([...TEXT_TYPES, "number", "boolean", "date", "file"]),
  Schema.Struct({ choice: Schema.Array(Schema.String).check(Schema.isMinLength(1)) }),
  Schema.Struct({ target: Schema.String }),
])
export type ScalarType = typeof ScalarType.Type

/** A field of a record: a scalar type, or a list of one. */
export const RecordFieldType = Schema.Union([ScalarType, Schema.Struct({ list: ScalarType })])
export type RecordFieldType = typeof RecordFieldType.Type

/** An object of named fields; `required` names the fields that must hold a value. */
export const RecordType = Schema.Struct({
  record: Schema.Record(Schema.String, RecordFieldType),
  required: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type RecordType = typeof RecordType.Type

/** A list of one scalar type, or of one record type. */
export const ListType = Schema.Struct({ list: Schema.Union([ScalarType, RecordType]) })
export type ListType = typeof ListType.Type

export const FieldType = Schema.Union([ScalarType, ListType, RecordType])
export type FieldType = typeof FieldType.Type

/** The kind of target any target fills (`{ target: "*" }`). */
export const ANY_KIND = "*"

/** Whether `type` is one of the text types. */
export const isTextType = (type: FieldType): type is TextType =>
  typeof type === "string" && (TEXT_TYPES as ReadonlyArray<string>).includes(type)

/** Whether `type` is a file (`FileValue`). */
export const isFileType = (type: FieldType): type is "file" => type === "file"

/** Whether `type` is a list. */
export const isListType = (type: FieldType): type is ListType =>
  typeof type === "object" && "list" in type

/** Whether `type` (a field type or a list's item type) is a record. */
export const isRecordType = (type: FieldType): type is RecordType =>
  typeof type === "object" && "record" in type

/** Whether the field `name` of `type` must hold a value. */
export const isRequiredField = (type: RecordType, name: string): boolean =>
  type.required?.includes(name) ?? false

const scalarAssignable = (from: ScalarType, to: ScalarType): boolean => {
  if (isTextType(to)) {
    // Text types, choices and targets (by their label) all fill a text input; the value is
    // checked at plan time.
    return isTextType(from) || (typeof from === "object" && ("choice" in from || "target" in from))
  }
  if (typeof to === "string") return from === to
  if ("choice" in to) {
    return (
      typeof from === "object" &&
      "choice" in from &&
      from.choice.every((v) => to.choice.includes(v))
    )
  }
  return (
    typeof from === "object" &&
    "target" in from &&
    (to.target === ANY_KIND || from.target === to.target)
  )
}

/**
 * Whether a record of `from` fills a record of `to`: every field `to` requires is in `from`, and
 * every field of `to` that `from` has is filled by it (a record with more fields fills one with
 * fewer). Whether an optional field of `from` holds a value is checked at run time.
 */
const recordAssignable = (from: RecordType, to: RecordType): boolean =>
  Object.entries(to.record).every(([name, type]) => {
    const given = from.record[name]
    if (given === undefined) return !isRequiredField(to, name)
    return assignable(given, type)
  })

/**
 * Whether a value of `from` may fill an input of `to`. Checked at save time (`launchableIssues`),
 * so that a wrong binding is a problem by its field, never a surprise at launch.
 * - Same type: yes. Text types fill any text type; the value is checked at plan time, so a `string`
 *   field bound to a `url` input fails there if it is not a URL.
 * - `choice` fills `choice` when its values are a subset, and any text type.
 * - `{ target: k }` fills `{ target: k }` and `{ target: "*" }`, and any text type (its label).
 * - `{ list: a }` fills `{ list: b }` when `a` fills `b`.
 * - A record fills a record with the same fields or more (`recordAssignable`); nothing else fills
 *   a record, and a record fills nothing else.
 * - `many`: a scalar field of a role with `many` gives a list, so the caller asks
 *   `assignable({ list: field }, input)`, which fills `{ list: b }` only.
 */
export const assignable = (from: FieldType, to: FieldType): boolean => {
  const fromList = isListType(from)
  const toList = isListType(to)
  if (fromList !== toList) return false
  if (fromList && toList) return assignable(from.list, to.list)
  const fromRecord = isRecordType(from)
  const toRecord = isRecordType(to)
  if (fromRecord !== toRecord) return false
  if (fromRecord && toRecord) return recordAssignable(from, to)
  return scalarAssignable(from as ScalarType, to as ScalarType)
}
