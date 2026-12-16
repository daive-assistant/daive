import { Schema } from "effect"
import { OutputForm } from "./OutputForm.ts"
import { OutputSpec } from "./Specs.ts"

/** What a run drew its output with: its form, the specs as they were, the presenter's version. */
export const DrawnOutput = Schema.Struct({
  form: OutputForm,
  specs: Schema.Array(OutputSpec),
  /** The view's version when the run ended (a build's digest); `null` for a form that is no view, or a view gone. */
  version: Schema.NullOr(Schema.String),
})
export type DrawnOutput = typeof DrawnOutput.Type
