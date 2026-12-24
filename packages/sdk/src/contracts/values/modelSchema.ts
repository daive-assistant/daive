import { Schema } from "effect"
import {
  type FieldAbout,
  type FieldModel as FieldType,
  isListType,
  isRecordType,
  isRequiredField,
} from "./FieldShape.ts"
import { FileValue } from "./Value.ts"

/** What a model reads of a target it gives: it is read as one wherever its type holds it. */
export const TARGET_WORDS = "A reference, a URL, or the exact name of one."

/** The words a person gave a field of a record or an item of a list, as a model reads them. */
export const aboutWords = (about: FieldAbout | undefined): string | undefined =>
  about?.description ?? about?.label

const described = (type: FieldType, about: FieldAbout | undefined): Schema.Top => {
  const schema = modelSchemaOf(type)
  const words = [
    aboutWords(about),
    typeof type === "object" && "target" in type ? TARGET_WORDS : undefined,
  ].filter((one) => one !== undefined)
  return words.length === 0 ? schema : schema.annotate({ description: words.join(" ") })
}

/**
 * The schema of a value a model gives a tool: plain JSON, a target by its reference or its URL,
 * the fields a record does not require optional. What the value must be beyond it (an address, a
 * date) is checked once it is given (`valueIssues`).
 */
export const modelSchemaOf = (type: FieldType): Schema.Top => {
  if (isListType(type)) return Schema.Array(described(type.list, type.item))
  if (isRecordType(type)) {
    return Schema.Struct(
      Object.fromEntries(
        Object.entries(type.record).map(([name, field]) => {
          const schema = described(field, type.about?.[name])
          return [name, isRequiredField(type, name) ? schema : Schema.optionalKey(schema)]
        }),
      ),
    )
  }
  if (typeof type === "object") {
    return "choice" in type ? Schema.Literals(type.choice) : Schema.String
  }
  switch (type) {
    case "number":
      return Schema.Number
    case "integer":
      return Schema.Int
    case "boolean":
      return Schema.Boolean
    case "file":
      return FileValue
    default:
      return Schema.String
  }
}
