import {
  CORE_SOURCE,
  NewNotification,
  reachedOf,
  type Session,
  SessionsMessages,
} from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Stream } from "effect"
import {
  NotificationCenter,
  QUOTA_REACHED_KEY,
  QUOTA_REACHED_KIND,
} from "../notifications/index.ts"
import { HeldSessions } from "../sessions/index.ts"

/**
 * Tells the person once that Claude's usage limit is reached, from the sessions whose turn waits
 * for it to reset (`reachedOf`, never from a number or an event alone). One notification of the
 * core, `quota.reached`, replaced in place when the time or the number of turns changes; it is
 * read once the last pause ends (`ConditionsLive`). The app wires it: the sessions know nothing of
 * notifications.
 */
export const QuotaNoticesLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const center = yield* NotificationCenter
    // What the notification says now, so that a change of the sessions that moves nothing of it
    // sends nothing.
    let told: { readonly until: number; readonly paused: number } | null = null
    const watch = (all: ReadonlyArray<Session>) =>
      Effect.gen(function* () {
        const reached = reachedOf(all, yield* Clock.currentTimeMillis)
        if (reached === null) {
          told = null
          return
        }
        if (told?.until === reached.until && told.paused === reached.paused) return
        told = reached
        yield* center
          .notify(
            CORE_SOURCE,
            new NewNotification({
              kind: QUOTA_REACHED_KIND,
              title: SessionsMessages.text("quotaReachedTitle", { until: reached.until }),
              body: SessionsMessages.text("quotaReachedBody", { count: reached.paused }),
              href: "/sessions",
              key: QUOTA_REACHED_KEY,
            }),
          )
          .pipe(
            // A notice refused never stops a session: the refusal is logged.
            Effect.catchTag("Refused", (refused) =>
              Effect.logWarning("A quota notice was refused", refused.message),
            ),
          )
      })
    yield* Effect.forkScoped(Stream.runForEach(sessions.changes, watch))
  }),
)
