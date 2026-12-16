import { Predicate, Schema } from "effect"

/** What one argument of a cue is, enough to draw a field for it (the Devtools' form). */
export const CueArg = Schema.Struct({
  name: Schema.String,
  /** `choice`: one of `choices`; `json`: anything else, typed as JSON. */
  kind: Schema.Literals(["string", "number", "integer", "boolean", "choice", "json"]),
  required: Schema.Boolean,
  choices: Schema.optionalKey(
    Schema.Array(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
  ),
  /** The schema's own description of it, when it has one (the plugin's words, in English). */
  description: Schema.optionalKey(Schema.String),
})
export type CueArg = typeof CueArg.Type

type Json = { readonly [key: string]: unknown }

const isJson = (value: unknown): value is Json => Predicate.isObject(value)

/** The kind of one property of a JSON Schema, its `null` alternative left aside (an optional). */
const argOf = (name: string, property: unknown, required: boolean): CueArg => {
  const options = isJson(property) && Array.isArray(property.anyOf) ? property.anyOf : [property]
  const kept = options.filter((one) => !(isJson(one) && one.type === "null"))
  const description =
    isJson(property) && typeof property.description === "string"
      ? { description: property.description }
      : {}
  const base = { name, required, ...description }
  // A number is `number` or the strings of its non-finite values: still a number to type.
  const numbers = kept.filter((one) => isJson(one) && one.type === "number")
  const [one] = kept
  if (numbers.length === 1 && kept.length > 1 && !Array.isArray((numbers[0] as Json).enum)) {
    return { ...base, kind: "number" }
  }
  if (kept.length !== 1 || !isJson(one)) return { ...base, kind: "json" }
  if (Array.isArray(one.enum)) {
    const choices = one.enum.filter(
      (value): value is string | number | boolean =>
        Predicate.isString(value) || Predicate.isNumber(value) || Predicate.isBoolean(value),
    )
    return { ...base, kind: "choice", choices }
  }
  switch (one.type) {
    case "string":
      return { ...base, kind: "string" }
    case "integer":
      return { ...base, kind: "integer" }
    case "number":
      return { ...base, kind: "number" }
    case "boolean":
      return { ...base, kind: "boolean" }
    default:
      return { ...base, kind: "json" }
  }
}

/**
 * The arguments of a cue whose `args` schema is `schema`, from its JSON Schema: one per property
 * of an object, in their order. `null` when it is not an object of properties: the arguments are
 * then typed as JSON.
 */
export const cueArgsOf = (schema: Schema.Top): ReadonlyArray<CueArg> | null => {
  let document: { readonly schema: unknown }
  try {
    document = Schema.toJsonSchemaDocument(schema)
  } catch {
    return null
  }
  const root = document.schema
  if (!isJson(root) || root.type !== "object" || !isJson(root.properties)) return null
  const required = new Set(
    Array.isArray(root.required) ? root.required.filter(Predicate.isString) : [],
  )
  return Object.entries(root.properties).map(([name, property]) =>
    argOf(name, property, required.has(name)),
  )
}
