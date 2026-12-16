import { Schema } from "effect"

/**
 * How sensitive a captured value is: what a page context, a recording or a
 * trace may hold of it, and what becomes of it when it leaves the machine.
 * - `secret`: a token, a password, a value of the vault. Never captured.
 * - `personal`: what names a person (a name, an email, a handle).
 * - `written`: written text (a title, a message, code, a conversation), whoever wrote it.
 * - `reference`: what points at something of the person's world (`team/api!42`, a path, a URL).
 * - `technical`: ids, counts, states, kinds, durations; what Daive itself chose.
 *
 * A string nobody classified counts as `written` (`UNCLASSIFIED`).
 */
export const Sensitivity = Schema.Literals([
  "secret",
  "personal",
  "written",
  "reference",
  "technical",
])
export type Sensitivity = typeof Sensitivity.Type

/** What a string field nobody classified counts as. */
export const UNCLASSIFIED: Sensitivity = "written"

/** The annotation that carries a field's class on its schema. */
export const SENSITIVITY_ANNOTATION = "daive/sensitivity"

/**
 * Classifies a schema: `title: Schema.String.pipe(classified("written"))`. The class rides on the
 * schema's annotations; `sensitivityOf` reads it back, so that a later redaction walks a schema
 * and knows what each field holds. Runtime behaviour is unchanged.
 */
export const classified =
  (sensitivity: Sensitivity) =>
  <S extends Schema.Top>(self: S): S["Rebuild"] =>
    self.annotate({ [SENSITIVITY_ANNOTATION]: sensitivity })

const isSensitivity = Schema.is(Sensitivity)

/** The class a schema was given with `classified`, `undefined` when none was. */
export const sensitivityOf = (schema: Schema.Top): Sensitivity | undefined => {
  const value = Schema.resolveAnnotations(schema)?.[SENSITIVITY_ANNOTATION]
  return isSensitivity(value) ? value : undefined
}
