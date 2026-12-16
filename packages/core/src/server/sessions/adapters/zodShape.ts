import { Schema } from "effect"
import * as z from "zod"

/**
 * The parameters of a tool as the SDK takes them: a zod schema per parameter, made of the JSON
 * Schema of the tool's own, so that the model sees each one's type and description. It is only
 * what the model reads: the tool decodes its arguments with its own schema.
 *
 * In a file of its own: whoever checks a tool's parameters (a test of the tools the core gives)
 * reads this one, and never the adapter of the real Claude Code.
 */
export const zodShapeOf = (parameters: Schema.Struct<Schema.Struct.Fields>) => {
  // Without fields, a struct is any value but null to JSON Schema: for the model, no parameter.
  if (Object.keys(parameters.fields).length === 0) return {}
  const document = Schema.toJsonSchemaDocument(parameters)
  const shape = z.fromJSONSchema({ ...document.schema, $defs: document.definitions })
  return shape instanceof z.ZodObject ? shape.shape : {}
}
