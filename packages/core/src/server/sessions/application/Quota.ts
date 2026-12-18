import { type QuotaWindow, sameQuota } from "@daive/sdk/contracts"
import { Context, Effect, Exit, Layer, Stream, SubscriptionRef } from "effect"
import { Redactor } from "../../platform/index.ts"
import { ClaudeCode, type ClaudeCodeError } from "../ports/ClaudeCode.ts"

/** How often the quota is read again while watched: it moves by a point every few minutes. */
export const QUOTA_POLL = "1 minute"

/**
 * How much of my Claude plan's limits I used (`ClaudeCode.quota`), for the header of the app. Each
 * read starts a process of Claude Code: one read serves every watcher of the same minute.
 */
export class Quota extends Context.Service<
  Quota,
  {
    /** The windows at once, then on every change, read every `QUOTA_POLL`; a failed read sends nothing. */
    readonly watch: Stream.Stream<ReadonlyArray<QuotaWindow>>
    /**
     * The windows now, one read through the cached read `watch` shares (50 s); fails as
     * `ClaudeCode.quota` does, its message not scrubbed.
     */
    readonly read: Effect.Effect<ReadonlyArray<QuotaWindow>, ClaudeCodeError>
    /**
     * The windows as last read by anyone (`watch`, `read`, `refresh`), at once and then on every
     * change; `null` before the first read. Reads nothing itself: the queue's gate holds what opens
     * a session on what is known.
     */
    readonly latest: Stream.Stream<ReadonlyArray<QuotaWindow> | null>
    /** Reads again now, past the shared read; a failed read keeps what was known. */
    readonly refresh: Effect.Effect<void>
  }
>()("@daive/core/server/sessions/Quota") {
  static readonly layer = Layer.effect(
    Quota,
    Effect.gen(function* () {
      const claude = yield* ClaudeCode
      const redactor = yield* Redactor
      const known = yield* SubscriptionRef.make<ReadonlyArray<QuotaWindow> | null>(null)
      // A little under the poll, so that each tick of a watcher reads afresh; a failure is not kept.
      const [read, invalidate] = yield* Effect.cachedInvalidateWithTTL(
        Effect.tap(claude.quota, (windows) => SubscriptionRef.set(known, windows)),
        (exit) => (Exit.isSuccess(exit) ? "50 seconds" : 0),
      )
      return Quota.of({
        read,
        latest: SubscriptionRef.changes(known).pipe(
          Stream.changesWith((a, b) => a === b || (a !== null && b !== null && sameQuota(a, b))),
        ),
        refresh: Effect.ignore(Effect.andThen(invalidate, read)).pipe(
          Effect.withSpan("sessions.Quota.refresh"),
        ),
        watch: Stream.tick(QUOTA_POLL).pipe(
          Stream.mapEffect(() =>
            read.pipe(
              Effect.map((windows): ReadonlyArray<ReadonlyArray<QuotaWindow>> => [windows]),
              Effect.catch((error) =>
                redactor.scrub(error.message).pipe(
                  Effect.flatMap((message) =>
                    Effect.logWarning(`The quota was not read: ${message}`),
                  ),
                  Effect.as([]),
                ),
              ),
            ),
          ),
          Stream.flattenIterable,
          Stream.changesWith(sameQuota),
        ),
      })
    }),
  )
}
