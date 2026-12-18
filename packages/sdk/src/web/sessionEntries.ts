import { Stream } from "effect"
import type { SessionEntry } from "../contracts/index.ts"
import { reconnecting } from "./client.ts"

/**
 * The entries `watch` gives, folded, subscribed again once the connection is back. The server
 * replays the whole conversation on every subscription, so each one folds from nothing; but only
 * the first shows that nothing: a later one keeps what is shown until its replay comes, so that a
 * lost connection never empties the conversation. Not exported by `@daive/sdk/web`:
 * `sessionEntriesAtom` is.
 */
export const foldedConversation = <E, R>(
  watch: Stream.Stream<SessionEntry, E, R>,
): Stream.Stream<ReadonlyArray<SessionEntry>, E, R> =>
  Stream.suspend(() => {
    let subscriptions = 0
    return reconnecting(
      Stream.suspend(() => {
        const folded = watch.pipe(
          // By chunk: a replay of a long conversation is one render, not one per entry.
          Stream.chunks,
          Stream.scan(
            (): ReadonlyArray<SessionEntry> => [],
            (entries, chunk: ReadonlyArray<SessionEntry>) => [...entries, ...chunk],
          ),
        )
        return subscriptions++ === 0 ? folded : Stream.drop(folded, 1)
      }),
    )
  })
