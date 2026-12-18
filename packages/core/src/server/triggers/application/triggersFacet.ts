import type * as Sdk from "@daive/sdk/server"
import type { TriggerEngine } from "./TriggerEngine.ts"

/**
 * The SDK's `Triggers` facet of the plugin `owner`: what it launches alone is recorded under its
 * id (`LaunchedBy.Trigger { trigger: "<owner>/<trigger>" }`), nobody behind it, in the queue
 * within the guardrails of the engine.
 */
export const triggersFacetOf = (
  engine: TriggerEngine["Service"],
  owner: string,
): Sdk.Triggers["Service"] => ({
  launch: (launch) => engine.launchFor(owner, launch),
})
