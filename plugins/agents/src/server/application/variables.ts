import { type ProjectVariable, VariablesMessages, variablesNamed } from "@daive/sdk/contracts"
import { type Catalog, RunFailed } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import type { AgentDocument } from "../../shared/document.ts"
import { variablesOf } from "../../shared/issues.ts"

/**
 * The variables of the project the instructions of `document` read, as they are now: what a run
 * keeps to its end. Fails it when one is not there.
 */
export const variablesFor = (
  catalog: Catalog["Service"],
  document: AgentDocument,
): Effect.Effect<ReadonlyArray<ProjectVariable>, RunFailed> =>
  Effect.gen(function* () {
    const names = variablesOf(document)
    if (names.length === 0) return []
    const snapshot = yield* Stream.runHead(catalog.changes)
    const all = Option.isSome(snapshot) ? snapshot.value.variables : []
    const missing = names.find((name) => !all.some((one) => one.name === name))
    if (missing !== undefined) {
      return yield* new RunFailed({
        message: VariablesMessages.text("issue.unknown", { name: missing }),
      })
    }
    return variablesNamed(all, names)
  })
