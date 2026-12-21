import { Atom } from "effect/reactivity"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * The key of `dryRunsAtom`: the rule `<owner>/<id>` and a `version` that changes with what its
 * dry runs read (its firings, my last look), so that a change reads them again.
 */
export const dryRunsKeyOf = (owner: string, rule: string, version: string): string =>
  JSON.stringify([owner, rule, version])

/** The dry runs of a rule, as `ListDryRuns` gives them, by `dryRunsKeyOf`. */
export const dryRunsAtom = Atom.family((key: string) => {
  const [owner, rule] = JSON.parse(key) as [string, string, string]
  return DaiveClient.query("ListDryRuns", { owner, rule })
})

/** What the dry run `run` and its steps held (`WatchWouldDos`), followed as it grows. */
export const heldWritesAtom = Atom.family((run: string) =>
  watchAtom(DaiveClient, "WatchWouldDos", { run }),
)

/** I looked at the dry runs of a rule, up to one launched at `upTo`. */
export const seenDryRunsAtom = DaiveClient.mutation("SeenDryRuns")

/** The rule starts as a dry run again ("Dry run again", the Undo of Go live). */
export const dryRunRuleAtom = DaiveClient.mutation("DryRunRule")
