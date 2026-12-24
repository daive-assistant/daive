import { NAMED_WORD, SEEN_WORD, TARGET_WORD, TYPE_LIMITS } from "./typeSchema.ts"

/**
 * How a type is written, for the model that writes one (the author of an agent, a script, a
 * workflow, a template): one text, so that each is told what `FieldType` reads. English.
 */
export const TYPE_GUIDE = `A type is a short word or a JSON Schema.
- Short: "string" (one line), "text" (several lines), "markdown", "number", "boolean", "date", "url", "branch", "path", { "choice": ["small", "large"] }, { "target": "<kind>" } (a target itself, or a relation: an item of the schema of that name, "schemas.contact"), { "list": <one of them> }.
- JSON Schema, for anything nested, a whole number or a time: { "type": "object", "properties": { "file": { "type": "string", "format": "path", "description": "Where it is" }, "lines": { "type": "array", "items": { "type": "integer" } } }, "required": ["file"] }. Objects and arrays hold each other, ${TYPE_LIMITS.depth} levels at most.
- What Daive reads of JSON Schema: type (string, number, integer, boolean, array, object, one per schema), enum of texts, format of a string (uri, date, date-time, multiline, markdown, branch, path), items, properties, required, title, description, and { "type": "object", "${TARGET_WORD}": "<kind>" } for a target or a relation (an array of them for a relation to several). Any other word ($ref, anyOf, pattern, minimum, additionalProperties) is a problem, never ignored: say it in the description instead.
- A type with "${NAMED_WORD}" refers to that schema of the project and follows it: Daive gives it the schema's shape. Keep that word, and "${SEEN_WORD}" beside it (the shape the person last checked), as they are.`
