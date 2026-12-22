import { Schema } from "effect"
import { type Subject, subjectKey } from "../actions/Action.ts"
import { FieldType } from "../values/FieldType.ts"
import type { Trust } from "../values/Trust.ts"
import { Value } from "../values/Value.ts"

/**
 * A variable of the project, as the catalog gives it to what may use it: a constant with a type,
 * the same for the whole team (`<project>/variables/<name>.json`). Only those without a problem.
 */
export const ProjectVariable = Schema.Struct({
  /** What the code and the references name (`amplifyBackendDevs`). */
  name: Schema.String,
  description: Schema.String,
  type: FieldType,
  value: Value,
  /** Its type and value are as I saved or approved them on this machine. */
  approved: Schema.Boolean,
  /** The fingerprint of its type and value: what an approval is of. */
  digest: Schema.String,
})
export type ProjectVariable = typeof ProjectVariable.Type

/** The head of a reference to a variable: `{{ vars.amplifyBackendDevs }}`. */
export const VARIABLES_HEAD = "vars"

/** `vars.amplifyBackendDevs`: how a reference names the variable `name`. */
export const variableRef = (name: string): string => `${VARIABLES_HEAD}.${name}`

/** The page of the variable `name` in Settings. */
export const variableRoute = (name: string): string =>
  `/settings/variables/v/${encodeURIComponent(name)}`

/** Who wrote the value of `variable`: me once I approved it, a colleague until then. */
export const variableTrust = (variable: Pick<ProjectVariable, "approved">): Trust =>
  variable.approved ? "own" : "team"

/** The variables of `all` that `names` name, each once, in the order of `names`. */
export const variablesNamed = <A extends { readonly name: string }>(
  all: ReadonlyArray<A>,
  names: ReadonlyArray<string>,
): ReadonlyArray<A> =>
  [...new Set(names)].flatMap((name) => all.find((one) => one.name === name) ?? [])

/** An action that says which variables it uses (`Launchable.variables`). */
interface UsesVariables {
  readonly subject: Subject
  readonly variables?: ReadonlyArray<string>
}

/** The actions of `actions` that use each variable, by its name, each action once. */
export const variableUsesOf = <A extends UsesVariables>(
  actions: ReadonlyArray<A>,
): ReadonlyMap<string, ReadonlyArray<A>> => {
  const uses = new Map<string, Array<A>>()
  for (const action of actions) {
    for (const name of new Set(action.variables ?? [])) {
      const held = uses.get(name) ?? []
      const key = subjectKey(action.subject)
      if (!held.some((one) => subjectKey(one.subject) === key)) uses.set(name, [...held, action])
    }
  }
  return uses
}
