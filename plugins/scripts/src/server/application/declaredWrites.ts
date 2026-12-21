import type { OperationInfo } from "@daive/sdk/contracts"
import type { Catalog } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import { writesIssues } from "../../shared/issues.ts"
import type { ScriptInfo } from "../../shared/script.ts"
import type { Scripts } from "./Scripts.ts"

/**
 * The scripts held against the functions the plugins offer now: the issues of the writes each one
 * declares (`writesIssues`), which its folder alone cannot tell.
 */

type Functions = ReadonlyArray<OperationInfo>

/** The functions the plugins offer now; none while the catalog has not said. */
export const functionsNow = (catalog: Catalog["Service"]): Effect.Effect<Functions> =>
  Effect.map(
    Stream.runHead(catalog.changes),
    Option.match({ onNone: () => [], onSome: (snapshot) => snapshot.functions }),
  )

/** `script` with the issues of its declared writes, against `functions`. */
export const withWritesIssues = (script: ScriptInfo, functions: Functions): ScriptInfo => {
  const issues = writesIssues(script.file, functions)
  return issues.length === 0 ? script : { ...script, issues: [...script.issues, ...issues] }
}

/** What of `functions` those issues read. */
const readOf = (functions: Functions): string =>
  functions.map((one) => `${one.id} ${one.effect}`).join("\n")

/**
 * Every script with the issues of its declared writes, at once, then on every change of a script
 * or of the functions, and of `approvals` when it is given (`Approvals.changes`: what the catalog
 * says of a script depends on whether I approved its folder). The catalog lists these very scripts:
 * a change of it that moves no function emits nothing, or the two would feed one another for ever.
 */
export const checkedScripts = (
  scripts: Scripts["Service"],
  catalog: Catalog["Service"],
  approvals?: Stream.Stream<unknown>,
): Stream.Stream<ReadonlyArray<ScriptInfo>> => {
  const checked = Stream.zipLatestWith(
    scripts.changes,
    catalog.changes.pipe(
      Stream.map((snapshot) => snapshot.functions),
      Stream.changesWith((a, b) => readOf(a) === readOf(b)),
    ),
    (all, functions) => all.map((script) => withWritesIssues(script, functions)),
  )
  return approvals === undefined ? checked : Stream.zipLatestWith(checked, approvals, (all) => all)
}
