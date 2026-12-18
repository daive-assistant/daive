import type { EventCursor, EventMatch, WakeFacts } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/** What `JournalCursor` answers. */
export interface JournalReads {
  /**
   * The first event after `from` that `match` waits for (`eventMatches`), with what Claude may read
   * of it; `null` when none is kept. An event Daive made happen (`byDaive`) does not count.
   */
  readonly happened: (
    match: EventMatch,
    from: EventCursor,
  ) => Effect.Effect<{ readonly at: number; readonly facts: WakeFacts } | null>
}

/**
 * What the sessions read of the journal of the events, without knowing it: whether the event a
 * sleep would wait for already happened. Filled by `app/` (`SessionWakesLive.ts`), which sees the
 * events and their kinds. Optional: without it (a test of the sessions alone), nothing happened.
 */
export class JournalCursor extends Context.Service<JournalCursor, JournalReads>()(
  "@daive/core/server/sessions/JournalCursor",
) {}
