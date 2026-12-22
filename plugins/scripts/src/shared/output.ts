import {
  checkValue,
  type Issue,
  isListType,
  isRequired,
  issueOf,
  issuePlace,
  issueText,
  type OutputSpec,
  type Value,
  withNamedTargets,
} from "@daive/sdk/contracts"
import { ScriptMessages } from "../messages.ts"

/**
 * The declared outputs of a script, read from what its default export returned.
 * - `Parsed`: `values` are checked, a target in them maybe still named by a text; `unparsed` are the
 *   `{ target }` outputs given as text. The server reads both with `Catalog.parse` (a text that
 *   names nothing fails as a wrong value would).
 * - `Invalid`: the run fails with `issue` (`output.missing`, `output.invalid`).
 */
export type ReturnedOutputs =
  | {
      readonly _tag: "Parsed"
      readonly values: Readonly<Record<string, Value>>
      readonly unparsed: Readonly<Record<string, string>>
    }
  | { readonly _tag: "Invalid"; readonly issue: Issue }

const isTargetOutput = (spec: OutputSpec): boolean => {
  const scalar = isListType(spec.type) ? spec.type.list : spec.type
  return typeof scalar === "object" && "target" in scalar
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Reads the declared outputs of `value`, what a script's default export returned (as JSON): each
 * declared name of the object, `null` as absent, checked with `checkValue`; a `{ target }` output
 * given as a string is left `unparsed`, one inside a list or an object stays as it was written. The object's other keys are not outputs: they go to the
 * run's log. A value that is not an object gives no output, so a required one is then missing.
 * Pure.
 */
export const outputsOfReturned = (
  value: unknown,
  outputs: ReadonlyArray<OutputSpec>,
): ReturnedOutputs => {
  const object = isObject(value) ? value : {}
  const values: Record<string, Value> = {}
  const unparsed: Record<string, string> = {}
  for (const spec of outputs) {
    const given = Object.hasOwn(object, spec.name) ? object[spec.name] : undefined
    if (given === undefined || given === null) {
      if (isRequired(spec)) {
        const issue = issueOf(ScriptMessages.text("output.missing", { name: spec.name }), spec.name)
        return { _tag: "Invalid", issue }
      }
      continue
    }
    if (isTargetOutput(spec) && typeof given === "string") {
      unparsed[spec.name] = given
      continue
    }
    const named = withNamedTargets(spec.type, given as Value, ({ kind, text }) => ({
      kind,
      id: text,
      label: text,
    }))
    const problem = checkValue(spec.type, named)
    if (problem !== null) {
      const text = ScriptMessages.text("output.invalid", {
        name: issuePlace(spec.name, problem),
        reason: issueText(problem),
      })
      return { _tag: "Invalid", issue: issueOf(text, spec.name) }
    }
    values[spec.name] = given as Value
  }
  return { _tag: "Parsed", values, unparsed }
}
