import { type InputSpec, readTargets, type TargetSummary, type Value } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { LAUNCH_TEXTS } from "../domain/launchTexts.ts"

/**
 * The inputs a model gave an action, the references and the URLs it wrote for targets read as them
 * (`readTargets`, at any depth); refused with the first that names none, in English.
 */
export const namedInputs = (
  specs: ReadonlyArray<InputSpec>,
  given: Readonly<Record<string, Value>>,
  parse: (text: string, kind: string) => Effect.Effect<ReadonlyArray<TargetSummary>>,
) =>
  Effect.gen(function* () {
    const inputs: Record<string, Value> = { ...given }
    for (const { name, type } of specs) {
      const value = Object.hasOwn(given, name) ? given[name] : undefined
      if (value === undefined) continue
      const read = yield* readTargets(type, value, parse)
      const [unknown] = read.unknown
      if (unknown !== undefined) {
        return yield* Effect.fail({ message: LAUNCH_TEXTS.unknownTarget(unknown.text) })
      }
      inputs[name] = read.value
    }
    return inputs
  })
