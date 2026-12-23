import {
  bindingFor,
  type InputSpec,
  isOutsideWorkspaces,
  sampleValueOf,
  targetFills,
  type Value,
  valueIssues,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { exampleTargetOf, madeUpTarget } from "../../shared/example.ts"
import type { ScriptFile } from "../../shared/script.ts"

/**
 * The example data a test starts with, input by input: the value I keep in `script.json`
 * (`example`) while it fits its input, else the input's default, else one made up from its type.
 * Pure.
 */

type Example = Pick<ScriptFile, "inputs" | "example">

/** The value kept for `input`, `undefined` when there is none or it no longer fits. */
const keptOf = (file: Example, input: InputSpec): Value | undefined => {
  const kept = Object.hasOwn(file.example ?? {}, input.name)
    ? file.example?.[input.name]
    : undefined
  return kept !== undefined && valueIssues(input.type, kept).length === 0 ? kept : undefined
}

const madeUpOf = ({ name, type }: InputSpec): Value =>
  typeof type === "object" && "target" in type
    ? madeUpTarget(type.target)
    : sampleValueOf(type, name)

/** The example of each input, by name. A file has none: only a launch gives one. */
export const exampleInputsOf = (file: Example): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    file.inputs.flatMap((input) => {
      const value = keptOf(file, input) ?? input.default ?? madeUpOf(input)
      return value === null ? [] : [[input.name, value]]
    }),
  )

/** `file` whose example says `value` for the input `name`; `null`: nothing kept, made up again. */
export const withExample = (file: ScriptFile, name: string, value: Value): ScriptFile => {
  const { example, ...rest } = file
  const { [name]: _, ...others } = example ?? {}
  const next = value === null ? others : { ...others, [name]: value }
  return Object.keys(next).length === 0 ? rest : { ...rest, example: next }
}

/**
 * What the launch dialog of a test starts with: the example of each input the launch would not fill
 * by itself, with its default or, when the test is on a real workspace, from that workspace.
 */
export const testInputsOf = (file: ScriptFile): Readonly<Record<string, Value>> => {
  const example = exampleInputsOf(file)
  const onWorkspace = exampleTargetOf(file) === null && !isOutsideWorkspaces(file)
  const binding = onWorkspace ? bindingFor(file, WORKSPACE_KIND) : undefined
  const filled = (input: InputSpec) =>
    (input.default ?? null) !== null ||
    (onWorkspace &&
      (binding?.inputs?.[input.name] !== undefined || targetFills(WORKSPACE_KIND, input)))
  return Object.fromEntries(
    file.inputs.flatMap((input) => {
      const value = example[input.name]
      return value === undefined || (keptOf(file, input) === undefined && filled(input))
        ? []
        : [[input.name, value]]
    }),
  )
}
