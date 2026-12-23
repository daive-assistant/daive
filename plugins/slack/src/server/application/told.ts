import { entityRefOf } from "@daive/sdk/contracts"
import type { Journal } from "@daive/sdk/server"
import { Effect } from "effect"
import { CHANNEL, SlackPlugin, tsOfThreadId } from "../../shared/index.ts"
import type { Reference } from "../domain/feed.ts"

/** The messages of a channel read from its events, at most: the last ones. */
const TOLD_MAX = 1_000

/**
 * What the events kept of a channel I follow, the last month: who and where, never a word. Unlike
 * what is in memory, it outlives a restart.
 */
export const toldOf = (
  journal: Journal["Service"],
  channel: string,
): Effect.Effect<ReadonlyArray<Reference>> =>
  Effect.map(
    journal.of(entityRefOf(SlackPlugin.id, CHANNEL, channel), { limit: TOLD_MAX }),
    (events) =>
      events.flatMap(({ key, data }) =>
        key === undefined || typeof data.thread !== "string"
          ? []
          : [{ thread: data.thread, ts: tsOfThreadId(key), mine: data.mine === true }],
      ),
  )
