import type { CatalogSnapshot, Refused } from "@daive/sdk/contracts"
import { Catalog, Rules } from "@daive/sdk/server"
import { Effect, type Scope, Semaphore, Stream } from "effect"
import { agentIn, followProblemOf } from "../../shared/index.ts"
import { isSaved, rulesOf } from "../domain/watchRules.ts"
import type { SlackFeed } from "./feed.ts"
import type { Watches } from "./Watches.ts"

/**
 * Keeps each channel I follow as a rule of the core's automations, which gathers what is written
 * there and launches its agent: the plugin has no timer, no queue and no engine of its own. The
 * files are the truth; a rule they already make is left alone.
 */
export interface WatchRules {
  /** Gives the core the rules the files and the agents make now. Refused, it keeps those it has. */
  readonly sync: Effect.Effect<void, Refused>
}

/**
 * The rules as the files say them, before the layer is there, then on every change of the files, of
 * the channels' names and of whether their agents can follow one.
 */
export const makeWatchRules = (parts: {
  readonly watches: Watches
  readonly feed: SlackFeed
}): Effect.Effect<WatchRules, never, Catalog | Rules | Scope.Scope> =>
  Effect.gen(function* () {
    const { watches, feed } = parts
    const rules = yield* Rules
    const catalog = yield* Catalog
    const lock = yield* Semaphore.make(1)

    /** The agents of the channels I follow that cannot follow one. One nobody knows is not among them. */
    const unfitIn = ({ launchables }: CatalogSnapshot): ReadonlyArray<string> => {
      const names = new Set(Array.from(watches.now().watches.values(), ({ agent }) => agent))
      return [...names].filter((name) => {
        const agent = agentIn(launchables, name)
        return agent !== undefined && followProblemOf(agent) !== null
      })
    }

    const sync = lock.withPermits(1)(
      Effect.gen(function* () {
        const { place } = yield* feed.now
        const saved = yield* rules.list
        const [snapshot] = yield* Stream.runCollect(Stream.take(catalog.changes, 1))
        const unfit = snapshot === undefined ? [] : unfitIn(snapshot)
        const list = watches.now()
        const specs = rulesOf({
          watches: list.watches.values(),
          unreadable: list.unreadable.map((one) => one.id),
          saved,
          nameOf: (channel) => place?.channels.get(channel)?.name,
          fits: (name) => !unfit.includes(name),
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
    const unfit = catalog.changes.pipe(
      Stream.map((snapshot) => unfitIn(snapshot).toSorted().join(" ")),
      Stream.changes,
    )
    yield* Stream.merge(watches.changes, Stream.merge(names, unfit)).pipe(
      Stream.runForEach(() => synced),
      Effect.forkScoped,
    )
    return { sync }
  })
