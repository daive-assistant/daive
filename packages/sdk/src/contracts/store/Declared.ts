import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/**
 * The stores of the project's plugins as they declare them, by whole names (`<plugin>.<name>`):
 * what the code I write reads them by (`RunScope.stores`), and what its editors type it from.
 */

/** A field of a kind: its type, or the kind whose row's id it holds (`owner`: that row owns it). */
export const DeclaredField = Schema.Union([
  Schema.Literals(["string", "number", "boolean", "string[]"]),
  Schema.Struct({ ref: Schema.String, owner: Schema.optionalKey(Schema.Literal(true)) }),
])
export type DeclaredField = typeof DeclaredField.Type

/** A kind of row a plugin keeps. */
export const DeclaredKind = Schema.Struct({
  /** Its whole name, `<plugin>.<kind>`. */
  kind: Schema.String,
  /** What its ids are. */
  id: Schema.Literals(["string", "number"]),
  /**
   * The fields a query may narrow by, with their types. A row may hold more, which its plugin
   * does not declare; what it reads on demand for one row (`KindSpec.lazy`) is not among them.
   */
  fields: Schema.Record(Schema.String, DeclaredField),
  /** The field a relation keeps of a row; without it, its id. */
  keyField: Schema.optionalKey(Schema.String),
  /** The field a row is called by; without it, the one that says best what it is. */
  labelField: Schema.optionalKey(Schema.String),
})
export type DeclaredKind = typeof DeclaredKind.Type

/** A data source a plugin reads rows through. */
export const DeclaredSource = Schema.Struct({
  /** Its whole name, `<plugin>.<source>`. */
  source: Schema.String,
  label: Text,
  /** The kinds it reads (whole names); the rows they own come with them. */
  kinds: Schema.Array(Schema.String),
})
export type DeclaredSource = typeof DeclaredSource.Type

/** The store of one plugin, as declared. */
export const DeclaredStore = Schema.Struct({
  plugin: Schema.String,
  /** In the order it declared them. */
  kinds: Schema.Array(DeclaredKind),
  sources: Schema.Array(DeclaredSource),
})
export type DeclaredStore = typeof DeclaredStore.Type
