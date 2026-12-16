import { Schema } from "effect"

/**
 * How a run's outputs are made and shown; its data are always the run's outputs.
 * - `fields`: the declared outputs are the deliverable, shown labelled.
 * - `text`: one output, `text` (`TEXT_OUTPUT`), of type `markdown`, shown rendered.
 * - `view`: a plugin's presenter draws the outputs from `ref` (a template); they are its inputs.
 *
 * In a file: `{ "form": "text" }`, `{ "form": "view", "presenter": "templates", "ref": "report" }`.
 */
export const OutputForm = Schema.Union([
  Schema.Struct({ form: Schema.Literal("fields") }),
  Schema.Struct({ form: Schema.Literal("text") }),
  Schema.Struct({ form: Schema.Literal("view"), presenter: Schema.String, ref: Schema.String }),
]).pipe(Schema.toTaggedUnion("form"))
export type OutputForm = typeof OutputForm.Type

/** The name of the one output of a `text` form. */
export const TEXT_OUTPUT = "text"

/** The words of a form as one scalar (`outputForm` in events, the page context): `fields`, `text`, `view`. */
export type OutputFormKey = OutputForm["form"]

/** `form`'s key, as events and the page context record it. */
export const outputFormKey = (form: OutputForm): OutputFormKey => form.form

/** Who owns an own view: an action, by its kind and name (a draft says `draft:<id>`). */
export const OutputOwner = Schema.Struct({ kind: Schema.String, name: Schema.String })
export type OutputOwner = typeof OutputOwner.Type
