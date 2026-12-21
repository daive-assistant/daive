import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { LabelledRef } from "../values/Value.ts"

/**
 * What a confirmation shows: exactly what a yes does. No secret. It is kept with the run while its
 * card waits (`Wait.Confirm`), and after it only for a dry run, as what it held (`WouldDo`),
 * scrubbed. A session tool with `confirm` draws it on its card before the call goes on.
 */
export const OperationPreview = Schema.Struct({
  operation: Schema.String,
  label: Text,
  /** What it acts on; `null` for an operation that takes no target, or a kind's own step. */
  target: Schema.NullOr(LabelledRef),
  /** The text that will leave, as it will leave (a comment's Markdown, mentions escaped); `null` when there is none. */
  text: Schema.NullOr(Schema.String),
  /** Other effects in plain words: "Mentions @bob", "Moves to In progress". */
  facts: Schema.Array(Schema.Struct({ label: Text, value: Schema.String })),
})
export type OperationPreview = typeof OperationPreview.Type
