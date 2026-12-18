import {
  type QuotaReading,
  type QuotaView,
  type QuotaWindow,
  sameQuota,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Exit, Layer, Ref, Stream, SubscriptionRef } from "effect"
import { Redactor } from "../../platform/index.ts"
import { forecastOf } from "../domain/quotaForecast.ts"
import { outsideOf, type Spend, spendOf } from "../domain/quotaSpend.ts"
import { ClaudeCode, type ClaudeCodeError } from "../ports/ClaudeCode.ts"

/** How often the quota is read again while watched: it moves by a point every few minutes. */
export const QUOTA_POLL = "1 minute"

/** Whether two views say the same: the watch sends only what changed (its time of reading aside). */
const sameView = (a: QuotaView, b: QuotaView) =>
  sameQuota(a.windows, b.windows) &&
  a.outside === b.outside &&
  JSON.stringify([a.forecast, a.spend]) === JSON.stringify([b.forecast, b.spend])

/** The readings kept in memory, for the forecast: two hours at the pace of a watched page. */
export const QUOTA_READINGS_KEPT = 120

/**
 * How much of my Claude plan's limits I used (`ClaudeCode.quota`), for the header of the app. Each
 * read starts a process of Claude Code: one read serves every watcher of the same minute. The
 * last `QUOTA_READINGS_KEPT` readings are kept in memory: where their pace leads is the forecast.
 */
export class Quota extends Context.Service<
  Quota,
  {
    /**
     * The windows, where their pace leads (`forecastOf`) and who spent what Daive spent
     * (`spendOf` of `spent`), at once, then on every change, read every `QUOTA_POLL`; a failed
     * read sends nothing.
     */
    readonly view: (spent: Effect.Effect<ReadonlyArray<Spend>>) => Stream.Stream<QuotaView>
    /**
     * The windows now, one read through the cached read `watch` shares (50 s); fails as
     * `ClaudeCode.quota` does, its message not scrubbed.
     */
    readonly read: Effect.Effect<ReadonlyArray<QuotaWindow>, ClaudeCodeError>
    /**
     * The windows as last read by anyone (`watch`, `read`, `refresh`) and when, at once and then on
     * every change of the windows; `null` before the first read. Reads nothing itself: the queue's
     * gate holds what opens a session on what is known.
     */
    readonly latest: Stream.Stream<QuotaReading | null>
    /** Reads again now, past the shared read; a failed read keeps what was known. */
    readonly refresh: Effect.Effect<void>
    /**
     * Reads when nothing was read, or tried, for more than `maxAgeMs`: a failed read is not tried
     * again before that long, and never stops the caller. Each read starts a process of Claude Code.
     */
    readonly readIfOlderThan: (maxAgeMs: number) => Effect.Effect<void>
  }
>()("@daive/core/server/sessions/Quota") {
  static readonly layer = Layer.effect(
    Quota,
    Effect.gen(function* () {
      const claude = yield* ClaudeCode
      const redactor = yield* Redactor
      const known = yield* SubscriptionRef.make<QuotaReading | null>(null)
      const readings = yield* Ref.make<ReadonlyArray<QuotaReading>>([])
      const attemptedAt = yield* Ref.make(0)
      // A little under the poll, so that each tick of a watcher reads afresh; a failure is not kept.
      const [read, invalidate] = yield* Effect.cachedInvalidateWithTTL(
        Effect.tap(claude.quota, (windows) =>
          Effect.flatMap(Clock.currentTimeMillis, (readAt) =>
            Effect.andThen(
              SubscriptionRef.set(known, { windows, readAt }),
              Ref.update(readings, (kept) =>
                [...kept, { windows, readAt }].slice(-QUOTA_READINGS_KEPT),
              ),
            ),
          ),
        ),
        (exit) => (Exit.isSuccess(exit) ? "50 seconds" : 0),
      )
      /** A read that fails is told in the log and never raised. */
      const readQuietly = read.pipe(
        Effect.asVoid,
        Effect.catch((error) =>
          redactor
            .scrub(error.message)
            .pipe(
              Effect.flatMap((message) => Effect.logWarning(`The quota was not read: ${message}`)),
            ),
        ),
      )
      return Quota.of({
        read,
        latest: SubscriptionRef.changes(known).pipe(
          Stream.changesWith(
            (a, b) => a === b || (a !== null && b !== null && sameQuota(a.windows, b.windows)),
          ),
        ),
        readIfOlderThan: Effect.fn("sessions.Quota.readIfOlderThan")(function* (maxAgeMs: number) {
          const now = yield* Clock.currentTimeMillis
          const last = Math.max(
            (yield* SubscriptionRef.get(known))?.readAt ?? 0,
            yield* Ref.get(attemptedAt),
          )
          if (now - last <= maxAgeMs) return
          yield* Ref.set(attemptedAt, now)
          yield* readQuietly
        }),
        refresh: Effect.ignore(Effect.andThen(invalidate, read)).pipe(
          Effect.withSpan("sessions.Quota.refresh"),
        ),
        view: (spent) =>
          Stream.tick(QUOTA_POLL).pipe(
            Stream.mapEffect(() =>
              read.pipe(
                Effect.flatMap((windows) =>
                  Effect.gen(function* () {
                    const now = yield* Clock.currentTimeMillis
                    const kept = yield* Ref.get(readings)
                    const spends = yield* spent
                    const view: QuotaView = {
                      windows,
                      readAt: (yield* SubscriptionRef.get(known))?.readAt ?? null,
                      forecast: windows.length === 0 ? null : forecastOf(kept, now),
                      spend: spendOf(spends, now),
                      outside: windows.length > 0 && outsideOf(kept, spends, now),
                    }
                    return [view] as ReadonlyArray<QuotaView>
                  }),
                ),
                Effect.catch((error) =>
                  redactor.scrub(error.message).pipe(
                    Effect.flatMap((message) =>
                      Effect.logWarning(`The quota was not read: ${message}`),
                    ),
                    Effect.as([] as ReadonlyArray<QuotaView>),
                  ),
                ),
              ),
            ),
            Stream.flattenIterable,
            Stream.changesWith(sameView),
          ),
      })
    }),
  )
}
