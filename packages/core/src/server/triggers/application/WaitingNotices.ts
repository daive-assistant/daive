import { Effect, Layer, Stream } from "effect"
import {
  AUTOMATION_WAITING_KIND,
  automationNoticeKey,
  type Waiting,
  waitingByRule,
  waitingChanges,
  waitingNoticeOf,
} from "../domain/notices.ts"
import { AutomationNotices } from "../ports/AutomationNotices.ts"
import { Rules } from "./Rules.ts"

/**
 * What waits for my go-ahead, told: one notice per rule (`automation.waiting`), sent again with
 * its count each time one more of its firings waits, and read once none of them does (I ran or
 * dismissed them). What waited when the core started was told before it stopped: only what comes
 * after is news.
 */
export const WaitingNoticesLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const rules = yield* Rules
    const notices = yield* AutomationNotices
    let told: ReadonlyMap<string, Waiting> = waitingByRule(yield* rules.firings)
    yield* Effect.forkScoped(
      Stream.runForEach(rules.firingsChanges, (firings) =>
        Effect.gen(function* () {
          const now = waitingByRule(firings)
          const { grew, emptied } = waitingChanges(told, now)
          told = now
          yield* Effect.forEach(
            grew,
            ([rule, waiting]) => notices.notify(waitingNoticeOf(rule, waiting)),
            { discard: true },
          )
          yield* Effect.forEach(
            emptied,
            (rule) => notices.ended(automationNoticeKey(rule), AUTOMATION_WAITING_KIND),
            { discard: true },
          )
        }),
      ),
    )
  }),
)
