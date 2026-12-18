import type { SeedContext } from "../../../packages/sdk/src/sandbox/index.ts"
import type { Incidents } from "./plugin.ts"

/** A seed that saves a choice the setting does not offer. */
export const seed = (context: SeedContext<typeof Incidents>) =>
  context.settings.save({ impact: "severe" })
