import { type QuotaWindow, sameQuota } from "@daive/sdk/contracts"
import { Context, Effect, Exit, Layer, Stream } from "effect"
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
  }
>()("@daive/core/server/sessions/Quota") {
  static readonly layer = Layer.effect(
    Quota,
    Effect.gen(function* () {
      const claude = yield* ClaudeCode
      const redactor = yield* Redactor
      // A little under the poll, so that each tick of a watcher reads afresh; a failure is not kept.
      const read = yield* Effect.cachedWithTTL(claude.quota, (exit) =>
        Exit.isSuccess(exit) ? "50 seconds" : 0,
      )
      return Quota.of({
        read,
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
