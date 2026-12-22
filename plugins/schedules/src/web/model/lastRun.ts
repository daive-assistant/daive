import type { RunSummary } from "@daive/sdk/contracts"
import { PLUGIN_ID } from "../../shared/routes.ts"

/**
 * The last run each schedule's rule started, by the schedule's name, from its runs the newest
 * first. A run I launched with Run now is mine, not its rule's: it is not among them.
 */
export const lastRunsOf = (runs: ReadonlyArray<RunSummary>): ReadonlyMap<string, RunSummary> => {
  const last = new Map<string, RunSummary>()
  for (const run of runs) {
    if (run.launchedBy._tag !== "Rule") continue
    const [owner, name] = run.launchedBy.rule.split("/")
    if (owner === PLUGIN_ID && name !== undefined && !last.has(name)) last.set(name, run)
  }
  return last
}
