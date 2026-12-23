import { entityRefOf } from "@daive/sdk/contracts"
import type { Journal } from "@daive/sdk/server"
import { Effect } from "effect"
import { CHANNEL, SlackPlugin, tsOfThreadId } from "../../shared/index.ts"
import type { Reference } from "../domain/feed.ts"

/** The messages of a channel read from its events, at most: the last ones, more than a month of it. */
const TOLD_MAX = 10_000

/**
 * What the events kept of the channels I follow, the last month: who and where, never a word. Unlike
 * what is in memory, it outlives a restart.
 */
export interface Told {
  /** The newest first: the very same list while nothing more is recorded of the channel. */
  readonly of: (channel: string) => Effect.Effect<ReadonlyArray<Reference>>
  /** Messages of `channel` were just recorded. */
  readonly recorded: (channel: string) => Effect.Effect<void>
}

/**
 * Every message heard in Slack asks for what was told, and the events of all of Daive are gone
 * through to find it: it is done once per channel, then again only once one of its own is recorded.
 */
export const makeTold = (journal: Pick<Journal["Service"], "of">): Told => {
  const held = new Map<string, ReadonlyArray<Reference>>()
  /** How many times something was recorded: what is read meanwhile may lack it. */
  let count = 0
  return {
    of: (channel) =>
      Effect.gen(function* () {
        const known = held.get(channel)
        if (known !== undefined) return known
        const before = count
        const events = yield* journal.of(entityRefOf(SlackPlugin.id, CHANNEL, channel), {
          limit: TOLD_MAX,
        })
        const told = events.flatMap(({ key, data }) =>
          key === undefined || typeof data.thread !== "string"
            ? []
            : [{ thread: data.thread, ts: tsOfThreadId(key), mine: data.mine === true }],
        )
        if (before === count) held.set(channel, told)
        return told
      }),
    recorded: (channel) =>
      Effect.sync(() => {
        count++
        held.delete(channel)
      }),
  }
}
