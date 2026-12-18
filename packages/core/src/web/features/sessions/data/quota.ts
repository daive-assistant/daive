import { DaiveClient, reconnecting } from "@daive/sdk/web"
import { Effect, Stream } from "effect"
import { Atom } from "effect/reactivity"

/**
 * The windows of my Claude plan's limits, where their pace leads and who spent what Daive spent,
 * as the server reads them every minute: one subscription for the whole app, subscribed again when
 * the connection comes back.
 */
export const quotaAtom = DaiveClient.runtime
  .atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchQuota", undefined)
        }),
      ),
    ),
  )
  .pipe(Atom.keepAlive)

/** Whether the menu of Claude's limit is open: its gauges, or `g u` from anywhere. */
export const quotaMenuAtom = Atom.make(false).pipe(Atom.keepAlive)
