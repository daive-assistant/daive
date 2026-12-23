import type { Refused } from "@daive/sdk/contracts"
import { Rules } from "@daive/sdk/server"
import { Effect, type Scope, Semaphore, Stream } from "effect"
import { isSaved, rulesOf } from "../domain/watchRules.ts"
import type { SlackFeed } from "./feed.ts"
import type { Watches } from "./Watches.ts"

/**
 * Keeps each channel I follow as a rule of the core's automations, which gathers what is written
 * there and launches its agent: the plugin has no timer, no queue and no engine of its own. The
 * files are the truth; a rule they already make is left alone.
 */
export interface WatchRules {
  /** Gives the core the rules the files make now. Refused, it keeps those it has. */
  readonly sync: Effect.Effect<void, Refused>
}

/** The rules as the files say them, before the layer is there, then on every change of either. */
export const makeWatchRules = (parts: {
  readonly watches: Watches
  readonly feed: SlackFeed
}): Effect.Effect<WatchRules, never, Rules | Scope.Scope> =>
  Effect.gen(function* () {
    const { watches, feed } = parts
    const rules = yield* Rules
    const lock = yield* Semaphore.make(1)

    const sync = lock.withPermits(1)(
      Effect.gen(function* () {
        const { place } = yield* feed.now
        const saved = yield* rules.list
        const list = watches.now()
        const specs = rulesOf({
          watches: list.watches.values(),
          unreadable: list.unreadable.map((one) => one.id),
          saved,
          nameOf: (channel) => place?.channels.get(channel)?.name,
        })
        if (!isSaved(specs, saved)) yield* rules.replace(specs)
      }),
    )
    const synced = Effect.catch(sync, ({ message }) =>
      Effect.logWarning("The rules of the channels I follow were refused", message),
    )

    yield* synced
    const names = feed.changes.pipe(
      Stream.mapEffect(() => feed.now),
      Stream.map(({ place }) => place?.channels),
      Stream.changes,
    )
    yield* Stream.merge(watches.changes, names).pipe(
      Stream.runForEach(() => synced),
      Effect.forkScoped,
    )
    return { sync }
  })
