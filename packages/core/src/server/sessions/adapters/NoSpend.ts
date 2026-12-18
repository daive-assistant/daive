import { Effect, Layer } from "effect"
import { QuotaSpend } from "../ports/QuotaSpend.ts"

/**
 * The `QuotaSpend` that knows of no spending: what the sessions' handlers are given where no run
 * owns a session (a test of the context alone). The adapter that follows the sessions' costs is
 * the app's (`app/QuotaSpendLive.ts`).
 */
export const NoSpend = {
  layer: Layer.succeed(QuotaSpend, QuotaSpend.of({ recent: Effect.succeed([]) })),
}
