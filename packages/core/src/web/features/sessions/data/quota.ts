import { DaiveClient, reconnecting } from "@daive/sdk/web"
import { Effect, Stream } from "effect"
import { Atom } from "effect/reactivity"

/**
 * The windows of my Claude plan's limits, as the server reads them every minute: one subscription
 * for the whole app, subscribed again when the connection comes back.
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
