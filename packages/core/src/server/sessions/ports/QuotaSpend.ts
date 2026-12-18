import { Context, type Effect } from "effect"
import type { Spend } from "../domain/quotaSpend.ts"

/**
 * What Daive spent of Claude lately, and who for: each rise of a session's cost, kept for
 * `SPEND_WITHIN_MS` in memory. Its adapter is in `app/` (`QuotaSpendLive`), which sees the runs
 * that own a session; the sessions know nothing of them.
 */
export class QuotaSpend extends Context.Service<
  QuotaSpend,
  {
    /** The spends of the last `SPEND_WITHIN_MS`, oldest first. */
    readonly recent: Effect.Effect<ReadonlyArray<Spend>>
  }
>()("@daive/core/server/sessions/QuotaSpend") {}
