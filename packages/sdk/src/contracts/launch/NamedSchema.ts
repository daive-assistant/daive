import { Schema } from "effect"
import { FieldType } from "../values/FieldType.ts"
import { Text } from "../values/Text.ts"

/**
 * A type with a name, which the editors of inputs and outputs offer beside the plain ones: an
 * object, a list or a choice. What uses it refers to it and follows it
 * (`namedSchemas.ts`).
 */
export const NamedSchema = Schema.Struct({
  /** `<plugin>.<name>` (`schemas.finding`). */
  name: Schema.String,
  /** The plugin that gives it; `core` for the core's own. */
  plugin: Schema.String,
  label: Text,
  /** What a value of it is, in English unless the person wrote it. */
  description: Schema.String,
  type: FieldType,
  /** The field each of its items is known by, of its own; without it, by the id Daive gives. */
  keyField: Schema.optionalKey(Schema.String),
  /** The field an item is called by where I pick one; without it, its title, its name or its first text. */
  labelField: Schema.optionalKey(Schema.String),
  /** I wrote it: the editors show it first. */
  mine: Schema.optionalKey(Schema.Literal(true)),
  /** Its page in Daive. */
  href: Schema.optionalKey(Schema.String),
})
export type NamedSchema = typeof NamedSchema.Type
