import { Effect, Schema, SchemaGetter, SchemaIssue } from "effect"
import {
  ANY_KIND,
  type FieldModel,
  FieldShape,
  FlatType,
  isFlatType,
  isListType,
  isRecordType,
  isRequiredField,
  isTextType,
  type RecordType,
  type ScalarType,
} from "./FieldShape.ts"
import { issueWords } from "./issueWords.ts"
import { schemaOfType, typeOfSchema } from "./typeSchema.ts"

export * from "./FieldShape.ts"

/** Whether `json` is written in the short notation: a word, or an object that holds its key. */
const isShortNotation = (json: Schema.Json): boolean =>
  typeof json === "string" ||
  (typeof json === "object" &&
    json !== null &&
    !Array.isArray(json) &&
    !("type" in json) &&
    ["choice", "target", "list", "record"].some((key) => key in json))

/** What an editor completes a hand-written type with: the short notation, or a JSON Schema. */
const writtenType = Schema.makeFilter<Schema.Json>(() => true, {
  toJsonSchema: () => ({
    anyOf: [
      Schema.toJsonSchemaDocument(FlatType).schema,
      { $ref: "http://json-schema.org/draft-07/schema#" },
    ],
  }),
})

/**
 * A field type as a person, or Claude, writes it in a `script.json` or an agent's file: the short
 * notation (`FlatType`) or a JSON Schema of the subset Daive reads (`typeSchema.ts`). What the
 * short notation can say is always written with it, so a file of before keeps its shape.
 */
export const FieldType: Schema.Codec<FieldModel, Schema.Json> = Schema.Json.check(writtenType).pipe(
  Schema.decodeTo(FieldShape, {
    decode: SchemaGetter.transformEffect(
      (json: Schema.Json, options): Effect.Effect<FieldModel, SchemaIssue.Issue> => {
        if (isShortNotation(json)) {
          return Schema.decodeUnknownEffect(FlatType)(json, options).pipe(
            Effect.mapError((error) => error.issue),
          )
        }
        const read = typeOfSchema(json)
        if (read._tag === "Type") return Effect.succeed(read.type)
        const [first] = read.problems
        return Effect.fail(
          new SchemaIssue.Pointer(
            first.at?.split(".") ?? [],
            new SchemaIssue.InvalidValue({ message: issueWords(first) }),
          ),
        )
      },
    ),
    encode: SchemaGetter.transform((type): Schema.Json => {
      if (!isFlatType(type)) return schemaOfType(type)
      const flat: FlatType = type
      return flat
    }),
  }),
)
export type FieldType = FieldModel

const scalarAssignable = (from: ScalarType, to: ScalarType): boolean => {
  if (isTextType(to)) {
    // Text types, choices and targets (by their label) all fill a text input; the value is
    // checked at plan time.
    return isTextType(from) || (typeof from === "object" && ("choice" in from || "target" in from))
  }
  // A whole number is a number, and a moment is a date; not the other way round.
  if (to === "number") return from === "number" || from === "integer"
  if (to === "date") return from === "date" || from === "datetime"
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
