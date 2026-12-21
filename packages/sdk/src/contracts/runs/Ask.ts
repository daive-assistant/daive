import { Schema } from "effect"
import { InputSpec, isRequired } from "../actions/Specs.ts"
import { type Issue, issueOf } from "../values/Issue.ts"
import { ValueMessages } from "../values/messages.ts"
import { Text } from "../values/Text.ts"
import { checkValue, Value } from "../values/Value.ts"
import { RunMessages } from "./messages.ts"
import { TrustedValue } from "./RunStep.ts"

/**
 * A question a run asks me (`RunScope.ask`), drawn by the core's card (`Host.RunWaits`) and
 * answered through `AnswerWait`. The core knows no workflow: a question is a title, what it shows,
 * its fields and its choices.
 */

/** One of the answers a question offers, by its name. */
export const AskChoice = Schema.Struct({ name: Schema.String, label: Text })
export type AskChoice = typeof AskChoice.Type

/** What a run asks me: its title, Markdown to read with who wrote it, fields to fill, choices. */
export const AskForm = Schema.Struct({
  title: Text,
  /** Markdown, with its trust: text written by others says so. */
  show: Schema.NullOr(TrustedValue),
  fields: Schema.Array(InputSpec),
  choices: Schema.Array(AskChoice),
})
export type AskForm = typeof AskForm.Type

/** My answer to a question: the choice I picked and the values of its fields, by name. */
export const AskAnswer = Schema.Struct({
  choice: Schema.String,
  values: Schema.Record(Schema.String, Value),
})
export type AskAnswer = typeof AskAnswer.Type

/** My answer to a wait of a run (`AnswerWait`): a write's yes or no, or a question's answer. */
export const WaitAnswer = Schema.TaggedUnion({
  Confirm: { allow: Schema.Boolean },
  Ask: AskAnswer.fields,
})
export type WaitAnswer = typeof WaitAnswer.Type

const isBlank = (value: Value): boolean =>
  value === null || (typeof value === "string" && value.trim() === "")

/**
 * `answer` checked against `form`: its choice is one the form offers (any, when it offers none),
 * no value names a field it does not have, and each field's value fits its type (`checkValue`),
 * a required one not left empty. The answer as kept (each field's value, its default when I left
 * it out), or the issues, each `at` its field's name.
 */
export const checkAnswer = (
  form: AskForm,
  answer: AskAnswer,
):
  | { readonly _tag: "Answer"; readonly answer: AskAnswer }
  | { readonly _tag: "Issues"; readonly issues: ReadonlyArray<Issue> } => {
  const issues: Array<Issue> = []
  if (form.choices.length > 0 && !form.choices.some((it) => it.name === answer.choice)) {
    issues.push(issueOf(RunMessages.text("ask.unknownChoice"), "choice"))
  }
  for (const name of Object.keys(answer.values)) {
    if (!form.fields.some((field) => field.name === name)) {
      issues.push(issueOf(RunMessages.text("ask.unknownField"), name))
    }
  }
  const values: Record<string, Value> = {}
  for (const field of form.fields) {
    const given = Object.hasOwn(answer.values, field.name)
      ? (answer.values[field.name] ?? null)
      : (field.default ?? null)
    if (isBlank(given)) {
      if (isRequired(field)) {
        issues.push(issueOf(ValueMessages.text("fieldMissing", { name: field.name }), field.name))
      }
      values[field.name] = null
      continue
    }
    const issue = checkValue(field.type, given)
    if (issue !== null) {
      issues.push({
        ...issue,
        at: issue.at === undefined ? field.name : `${field.name}.${issue.at}`,
      })
    }
    values[field.name] = given
  }
  return issues.length > 0
    ? { _tag: "Issues", issues }
    : { _tag: "Answer", answer: { choice: answer.choice, values } }
}
