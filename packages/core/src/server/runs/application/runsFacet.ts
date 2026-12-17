import type * as Sdk from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import type { Launcher } from "./Launcher.ts"
import type { RunLog } from "./RunLog.ts"
import type { Runs } from "./Runs.ts"

/** How many runs the `Runs` facet's `changes` follows: every run a plugin may show at once. */
export const RUNS_FOLLOWED = 500

/**
 * The SDK's `Runs` facet, the same for every plugin: reading runs, a run's log (the run must
 * exist: an unknown id is refused, as `get` does), and the core's Resume.
 */
export const runsFacetOf = (
  runs: Runs["Service"],
  log: RunLog["Service"],
  launcher: Launcher["Service"],
): Sdk.Runs["Service"] => ({
  get: (id) => runs.get(id),
  list: (filter) =>
    Effect.map(Stream.runHead(runs.changes(filter)), (found) => Option.getOrElse(found, () => [])),
  changes: runs.changes({ limit: RUNS_FOLLOWED }),
  log: (id) => Effect.andThen(runs.get(id), log.read(id)),
  resume: (id) => launcher.resume(id),
})

/**
 * The SDK's `Triggers` facet of the plugin `owner`: what it launches alone is recorded under its
 * id (`LaunchedBy.Trigger { trigger: "<owner>/<trigger>" }`), never attended.
 */
export const triggersFacetOf = (
  launcher: Launcher["Service"],
  owner: string,
): Sdk.Triggers["Service"] => ({
  launch: (launch) => launcher.launchByTrigger(owner, launch),
})
