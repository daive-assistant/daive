import { Schema } from "effect"
import { isTextKey, type Text, TextParam } from "./Text.ts"

/**
 * Something wrong with a definition or a value. A code, not a sentence: `code` is a Text key, so
 * the web renders it in the reader's language, and an editor maps it to a field through `at`.
 */
export const Issue = Schema.Struct({
  /** A Text key, e.g. `core.binding.fieldUnknown`, `agent.instructions.empty`. */
  code: Schema.String,
  params: Schema.optionalKey(Schema.Record(Schema.String, TextParam)),
  /** Where in the definition, as a dotted path: `inputs.2.name`, `bindings.0.inputs.iid`, `prepare.script`. */
  at: Schema.optionalKey(Schema.String),
})
export type Issue = typeof Issue.Type

/** The sentence of an issue: its code is the key, its params the message's. */
export const issueText = (issue: Issue): Text =>
  issue.params === undefined ? { key: issue.code } : { key: issue.code, params: issue.params }

/**
 * The issue whose sentence is `text`, a message of a catalog (`Catalog.text` gives a key), at
 * `at` when given. A literal has no code: it becomes the core's "unexpected" issue.
 */
export const issueOf = (text: Text, at?: string): Issue => {
  const base: Issue = isTextKey(text)
    ? text.params === undefined
      ? { code: text.key }
      : { code: text.key, params: text.params }
    : { code: UNEXPECTED }
  return at === undefined ? base : { ...base, at }
}

/** The code of an issue that has no better one. */
const UNEXPECTED = "core.platform.unexpected"
