import type { SeedContext } from "../../../packages/sdk/src/sandbox/index.ts"
import type { Incidents } from "./plugin.ts"

/** A seed that saves a secret as a value: a secret goes to the vault, never in the settings file. */
export const seed = (context: SeedContext<typeof Incidents>) =>
  context.settings.save({ token: "made-up" })
