import { type Issue, issueOf } from "../values/Issue.ts"
import { isLiteral, type Text } from "../values/Text.ts"
import type { Value } from "../values/Value.ts"
import { ActionsMessages, OutputIssueMessages } from "./messages.ts"
import { type OutputForm, TEXT_OUTPUT } from "./OutputForm.ts"
import { type InputSpec, isRequired, type OutputSpec } from "./Specs.ts"

/** At most this many bytes of JSON for all the outputs of one run. */
export const OUTPUT_LIMITS = { json: 256 * 1024 } as const

/** What Claude reads of the `text` output by default (English, as every description). */
export const TEXT_OUTPUT_DESCRIPTION =
  "Your deliverable for the person, in Markdown: the whole text they asked for. Write it here, not in your last message."

/** The output of a `text` form; `description` says what to write when the action says more. */
export const textOutputSpec = (description?: string): OutputSpec => ({
  name: TEXT_OUTPUT,
  type: "markdown",
  label: ActionsMessages.text("output.text"),
  description:
    description === undefined || description.trim() === "" ? TEXT_OUTPUT_DESCRIPTION : description,
})

/** Whether `outputs` are exactly the one of a `text` form. */
export const isTextShape = (outputs: ReadonlyArray<OutputSpec>): boolean =>
  outputs.length === 1 && outputs[0]?.name === TEXT_OUTPUT && outputs[0].type === "markdown"

/** What a model reads of a label or a help line: a person's words as they are, a key's name otherwise. */
const plainOf = (text: Text): string => (isLiteral(text) ? text.literal : text.key)

/**
 * The outputs a list of `inputs` calls for: names, types and labels kept, required as they are,
 * the description from the help line, or the label. `kept` keeps the descriptions already written.
 */
export const outputsOfInputs = (
  inputs: ReadonlyArray<InputSpec>,
  kept: ReadonlyArray<OutputSpec> = [],
): ReadonlyArray<OutputSpec> =>
  inputs.map((input) => {
    const before = kept.find((one) => one.name === input.name)
    const description = before?.description ?? plainOf(input.help ?? input.label)
    return {
      name: input.name,
      type: input.type,
      label: input.label,
      description: description.trim() === "" ? input.name : description,
      ...(isRequired(input) && input.default === undefined ? {} : { required: false }),
    }
  })

/** The size, in bytes of JSON, of a run's outputs. */
export const outputsSize = (outputs: { readonly [name: string]: Value }): number =>
  new TextEncoder().encode(JSON.stringify(outputs)).length

/**
 * The core's checks of an output (`core.output.*`), at `output`: a `fields` form with no output,
 * a `text` form without its one `text` output. A `view` form is not checked: nothing draws one
 * yet, and its run shows its fields.
 */
export const outputIssues = (
  form: OutputForm | undefined,
  outputs: ReadonlyArray<OutputSpec>,
): ReadonlyArray<Issue> => {
  if (form === undefined) return []
  switch (form.form) {
    case "fields":
      return outputs.length === 0
        ? [issueOf(OutputIssueMessages.text("fieldsEmpty"), "output")]
        : []
    case "text":
      return isTextShape(outputs) ? [] : [issueOf(OutputIssueMessages.text("textShape"), "output")]
    case "view":
      return []
  }
}
