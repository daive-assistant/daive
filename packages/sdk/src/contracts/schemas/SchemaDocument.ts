import { Effect, Schema, SchemaGetter } from "effect"
import { isNameable, schemaOf } from "../launch/namedSchemas.ts"
import { keyFieldsOf, labelFieldsOf } from "../launch/schemaIdentity.ts"
import {
  FieldShape,
  FieldType,
  isFileType,
  isListType,
  isRecordType,
  someType,
} from "../values/FieldType.ts"
import { type Issue, issueOf } from "../values/Issue.ts"
import { schemaOfType } from "../values/typeSchema.ts"
import { SchemasMessages } from "./messages.ts"

/**
 * The type of a schema of mine, or of the data of an event of mine: read as every type is
 * (`FieldType`), and always written as a JSON Schema, never in the short notation, since that is
 * what its file is for.
 */
export const WrittenSchema = Schema.Json.pipe(
  Schema.decodeTo(FieldShape, {
    decode: SchemaGetter.transformEffect((json: Schema.Json, options) =>
      Schema.decodeUnknownEffect(FieldType)(json, options).pipe(
        Effect.mapError((error) => error.issue),
      ),
    ),
    encode: SchemaGetter.transform((type) => schemaOfType(type)),
  }),
)

/** A schema I write, as its file holds it (`<project>/schemas/<name>.json`, in git). */
export const SchemaDocument = Schema.Struct({
  version: Schema.Literal(1),
  /** Its key and file name: lower case letters, digits and `_`. */
  name: Schema.String,
  /** What the editors of inputs and outputs show. */
  label: Schema.String,
  /** One sentence of what a value of it is; may be empty. */
  description: Schema.String,
  schema: WrittenSchema,
  /**
   * The field that is the key of an item, its own among all: what a relation to it keeps. Without
   * one, an item is known by the id Daive gives it.
   */
  keyField: Schema.optionalKey(Schema.String),
  /** The field an item is called by, where one is picked or shown; without one, it is guessed. */
  labelField: Schema.optionalKey(Schema.String),
})
export type SchemaDocument = typeof SchemaDocument.Type

/** What the name of a schema of mine may be. */
export const SCHEMA_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** What the whole names of my schemas start with. No plugin has this id: the folder is the core's. */
export const MY_SCHEMAS = "schemas"

/** The whole name of my schema `name`, as what refers to it says it (`x-daive-schema`). */
export const mySchemaName = (name: string): string => `${MY_SCHEMAS}.${name}`

const encodeDocument = Schema.encodeSync(SchemaDocument)

/** The text of a schema's file, as Daive writes it. */
export const schemaFileText = (document: SchemaDocument): string =>
  `${JSON.stringify(encodeDocument(document), null, 2)}\n`

const decodeText = Schema.decodeUnknownResult(Schema.fromJsonString(SchemaDocument))

/** The schema the text of a file holds, or why it does not read. */
export const readSchemaFile = (text: string) => decodeText(text)

/**
 * What is wrong with a schema by itself, each problem at its field (`name`, `label`, `schema`).
 * Pure: the editor shows them as I type, the server refuses a save that has any.
 */
export const schemaIssues = (document: SchemaDocument): ReadonlyArray<Issue> => {
  const found: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], at: string) => found.push(issueOf(text, at))
  const { name, label, schema } = document
  if (name === "") add(SchemasMessages.text("issue.nameEmpty"), "name")
  else if (!SCHEMA_NAME.test(name)) add(SchemasMessages.text("issue.nameInvalid"), "name")
  if (label.trim() === "") add(SchemasMessages.text("issue.labelEmpty"), "label")
  if (!isNameable(schema)) add(SchemasMessages.text("issue.shape"), "schema")
  else if (schemaOf(schema) !== null) add(SchemasMessages.text("issue.copy"), "schema")
  if (isRecordType(schema) && Object.keys(schema.record).length === 0) {
    add(SchemasMessages.text("issue.noField"), "schema")
  }
  if (isListType(schema) && isRecordType(schema.list) && !Object.keys(schema.list.record).length) {
    add(SchemasMessages.text("issue.noField"), "schema")
  }
  if (someType(schema, isFileType)) add(SchemasMessages.text("issue.file"), "schema")
  if (someType(schema, (type) => type !== schema && schemaOf(type) === mySchemaName(name))) {
    add(SchemasMessages.text("issue.itself"), "schema")
  }
  const { keyField, labelField } = document
  const fields = isRecordType(schema) ? schema : { record: {} }
  if (keyField !== undefined && !keyFieldsOf(fields).includes(keyField)) {
    add(SchemasMessages.text("issue.key", { field: keyField }), "keyField")
  }
  if (labelField !== undefined && !labelFieldsOf(fields).includes(labelField)) {
    add(SchemasMessages.text("issue.labelField", { field: labelField }), "labelField")
  }
  return found
}
