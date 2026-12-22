import { type ProjectVariable, VariablesMessages, variablesNamed } from "@daive/sdk/contracts"
import { type Catalog, RunFailed } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import type { ScriptInfo } from "../../shared/script.ts"
import type { Approvals } from "./Approvals.ts"

/** The variables of the project now; none while the catalog has not said. */
export const variablesNow = (
  catalog: Catalog["Service"],
): Effect.Effect<ReadonlyArray<ProjectVariable>> =>
  Effect.map(
    Stream.runHead(catalog.changes),
    Option.match({ onNone: () => [], onSome: (snapshot) => snapshot.variables }),
  )

/** The variables `names` of `all`; fails the run when one is not there. */
export const variablesAmong = (
  all: ReadonlyArray<ProjectVariable>,
  names: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<ProjectVariable>, RunFailed> => {
  const missing = names.find((name) => !all.some((one) => one.name === name))
  return missing === undefined
    ? Effect.succeed(variablesNamed(all, names))
    : Effect.fail(
        new RunFailed({ message: VariablesMessages.text("issue.unknown", { name: missing }) }),
      )
}

/** The variables `names` as they are now, for one run. */
export const variablesFor = (
  catalog: Catalog["Service"],
  names: ReadonlyArray<string> = [],
): Effect.Effect<ReadonlyArray<ProjectVariable>, RunFailed> =>
  names.length === 0
    ? Effect.succeed([])
    : Effect.flatMap(variablesNow(catalog), (all) => variablesAmong(all, names))

/** Whether `script` starts alone: its folder as I approved it, and each variable it uses too. */
export const isScriptApproved = (
  approvals: Approvals["Service"],
  catalog: Catalog["Service"],
  script: Pick<ScriptInfo, "name" | "digest" | "variables">,
): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    if (!(yield* approvals.isApprovedAs(script.name, script.digest))) return false
    const names = script.variables ?? []
    if (names.length === 0) return true
    return variablesNamed(yield* variablesNow(catalog), names).every((one) => one.approved)
  })
