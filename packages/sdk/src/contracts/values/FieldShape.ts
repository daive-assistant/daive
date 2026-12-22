import { Schema } from "effect"

/**
 * What a value may be: the model behind every input, output and field of Daive. `FieldType`
 * (`FieldType.ts`) is how it is written in a file and sent: the short notation of before, or a
 * JSON Schema (`typeSchema.ts`).
 *
 * - `string`: one line. `text`: several lines. `markdown`: several lines, rendered.
 * - `url`: http(s) only. `branch`: a git branch name. `path`: an absolute or relative file path.
 * - `number`: any finite number. `integer`: a whole one.
 * - `date`: ISO-8601, `2026-12-11` or `2026-12-11T10:42:00Z`. `datetime`: with its time, always.
 * - `file`: a file given whole, `{ name, mediaType, base64 }` (`FileValue`), at most
 *   `FILE_LIMITS.bytes`: what an operation may attach (a feedback's recording on the issue it
 *   creates). Only an operation's input takes it: no field of a target, no output, no list of files.
 * - `{ choice }`: one of the strings. `{ target }`: a target of that kind (`"*"`: any kind), as a
 *   `LabelledRef`.
 * - `{ list }`: a list of any type; `item` says in words what one of them is.
 * - `{ record, required? }`: an object of named fields, each of any type
 *   (`{ "record": { "file": "path", "line": "number", "tags": { "list": "string" } },
 *   "required": ["file"] }`); `about` says in words what a field is. A field not in `required`
 *   may be missing or `null`; a value may hold more fields than its type names.
 * - A choice, a list or a record may be a copy of a schema of the catalog: `named` is that schema's
 *   whole name (`schemas.finding`). The type says all it needs by itself, so nothing reads the
 *   schema to use it: the link only tells, once the schema changed, that the copy is behind
 *   (`namedSchemas.ts`).
 */
export const TEXT_TYPES = ["string", "text", "markdown", "url", "branch", "path"] as const
export type TextType = (typeof TEXT_TYPES)[number]

const FLAT_WORDS = [...TEXT_TYPES, "number", "boolean", "date", "file"] as const

const ChoiceType = Schema.Struct({
  choice: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
  named: Schema.optionalKey(Schema.String),
})
const TargetType = Schema.Struct({ target: Schema.String })

export const ScalarType = Schema.Union([
  Schema.Literals([...FLAT_WORDS, "integer", "datetime"]),
  ChoiceType,
  TargetType,
])
export type ScalarType = typeof ScalarType.Type

/** What a person says of a field of a record, or of the items of a list. */
export const FieldAbout = Schema.Struct({
  label: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
})
export type FieldAbout = typeof FieldAbout.Type

/** A list of one type. */
export interface ListType {
  readonly list: FieldModel
  readonly item?: FieldAbout
  readonly named?: string
}

/** An object of named fields; `required` names the fields that must hold a value. */
export interface RecordType {
  readonly record: { readonly [name: string]: FieldModel }
  readonly required?: ReadonlyArray<string>
  readonly about?: { readonly [name: string]: FieldAbout }
  readonly named?: string
}

/** What a type is once read. `FieldType.ts` exports it as `FieldType` too, beside its schema. */
export type FieldModel = ScalarType | ListType | RecordType

/** The model itself, whatever way it was written. */
export const FieldShape: Schema.Codec<FieldModel> = Schema.suspend(() =>
  Schema.Union([
    ScalarType,
    Schema.Struct({
      list: FieldShape,
      item: Schema.optionalKey(FieldAbout),
      named: Schema.optionalKey(Schema.String),
    }),
    Schema.Struct({
      record: Schema.Record(Schema.String, FieldShape),
      required: Schema.optionalKey(Schema.Array(Schema.String)),
      about: Schema.optionalKey(Schema.Record(Schema.String, FieldAbout)),
      named: Schema.optionalKey(Schema.String),
    }),
  ]),
)

// ——— Flat types ———

/** A scalar type of the short notation. */
export const FlatScalarType = Schema.Union([Schema.Literals(FLAT_WORDS), ChoiceType, TargetType])
export type FlatScalarType = typeof FlatScalarType.Type

/** A field of a flat record: a scalar type, or a list of one. What an event's field may be. */
export const RecordFieldType = Schema.Union([
  FlatScalarType,
  Schema.Struct({ list: FlatScalarType }),
])
export type RecordFieldType = typeof RecordFieldType.Type

/** A record of one level: the data of an event, and the only record of the short notation. */
export const FlatRecordType = Schema.Struct({
  record: Schema.Record(Schema.String, RecordFieldType),
  required: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type FlatRecordType = typeof FlatRecordType.Type

/**
 * The short notation of a type (`"number"`, `{ "choice": ["small", "large"] }`,
 * `{ "list": "markdown" }`, `{ "target": "forge.merge_request" }`): one list, one level of
 * record. It is what every file was written with before JSON Schema, so it never changes: what it
 * cannot say is written as a JSON Schema.
 */
export const FlatType = Schema.Union([
  FlatScalarType,
  Schema.Struct({ list: Schema.Union([FlatScalarType, FlatRecordType]) }),
  FlatRecordType,
])
export type FlatType = typeof FlatType.Type

const isFlatScalar = (type: FieldModel): boolean =>
  typeof type === "string"
    ? type !== "integer" && type !== "datetime"
    : ("choice" in type && type.named === undefined) || "target" in type

const isFlatRecord = (type: RecordType): boolean =>
  type.about === undefined &&
  type.named === undefined &&
  Object.values(type.record).every((field) =>
    isListType(field)
      ? field.item === undefined && field.named === undefined && isFlatScalar(field.list)
      : isFlatScalar(field),
  )

/** Whether the short notation says all of `type`. */
export const isFlatType = (type: FieldModel): type is FlatType => {
  if (isRecordType(type)) return isFlatRecord(type)
  if (!isListType(type)) return isFlatScalar(type)
  if (type.item !== undefined || type.named !== undefined) return false
  return isRecordType(type.list) ? isFlatRecord(type.list) : isFlatScalar(type.list)
}

// ——— Reading a type ———

/** The kind of target any target fills (`{ target: "*" }`). */
export const ANY_KIND = "*"

/** Whether `type` is one of the text types. */
export const isTextType = (type: FieldModel): type is TextType =>
  typeof type === "string" && (TEXT_TYPES as ReadonlyArray<string>).includes(type)

/** Whether `type` is a file (`FileValue`). */
export const isFileType = (type: FieldModel): type is "file" => type === "file"

/** Whether `type` is a list. */
export const isListType = (type: FieldModel): type is ListType =>
  typeof type === "object" && "list" in type

/** Whether `type` is a record. */
export const isRecordType = (type: FieldModel): type is RecordType =>
  typeof type === "object" && "record" in type

/** Whether `test` holds for `type` or for one of those in it, whatever the depth. */
export const someType = (type: FieldModel, test: (type: FieldModel) => boolean): boolean =>
  test(type) ||
  (isListType(type)
    ? someType(type.list, test)
    : isRecordType(type) && Object.values(type.record).some((field) => someType(field, test)))

/** Whether the field `name` of `type` must hold a value. */
export const isRequiredField = (type: RecordType, name: string): boolean =>
  type.required?.includes(name) ?? false
