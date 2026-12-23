import type { Connection, DataSourceHandle, TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { SlackConnection } from "../src/server/adapters/web.ts"
import type { SlackFeed } from "../src/server/application/feed.ts"
import {
  channelKind,
  type FollowedChannel,
  type FollowedChannels,
} from "../src/server/application/kind.ts"
import type { OpenedThreads } from "../src/server/application/opened.ts"
import { threadKind } from "../src/server/application/threadKind.ts"
import { makeThreads } from "../src/server/application/threads.ts"
import { type FeedState, NOTHING } from "../src/server/domain/feed.ts"
import type { LiveParams } from "../src/shared/index.ts"
import { watchOf } from "./home.ts"

/**
 * What the catalog asks of the plugin for every address someone wrote in a channel, again at each
 * message: whether it names a channel or a thread of Slack.
 */

const INCIDENTS = "C0INCIDENTS"
const THREAD = `${INCIDENTS}:1766484000.000100`
const LINK = `https://acme.slack.com/archives/${INCIDENTS}/p1766484000000100`

const setup = () => {
  let lists = 0
  const row = { name: "incidents", private: false, shared: false, followed: true }
  const channel = {
    id: INCIDENTS,
    row,
    watch: watchOf(INCIDENTS),
    url: `https://acme.slack.com/archives/${INCIDENTS}`,
  } as unknown as FollowedChannel
  const followed: FollowedChannels = {
    now: Effect.sync(() => {
      lists++
      return [channel]
    }),
    changes: Stream.never,
  }
  const state: FeedState = {
    ...NOTHING,
    place: {
      space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
      me: { id: "U0ADA", name: "ada" },
      channels: new Map([[INCIDENTS, row]]),
    },
  }
  const threads = makeThreads({
    connection: {} as Connection<SlackConnection>,
    feed: { now: Effect.succeed(state), states: Stream.never } as unknown as SlackFeed,
    opened: { now: Effect.succeed(new Map()), changes: Stream.never } as unknown as OpenedThreads,
    followed,
    read: () => Effect.never,
  })
  const kinds: ReadonlyArray<TargetKind<never>> = [
    threadKind({ threads, followed }),
    channelKind({ followed, source: {} as DataSourceHandle<LiveParams> }),
  ] as never
  /** What `text` names, by the ids of what is found. */
  const named = (text: string) =>
    Effect.map(
      Effect.forEach(
        kinds,
        (kind) => kind.parse?.(text, { guessed: true }) ?? Effect.succeed(null),
      ),
      (all) => all.flatMap((ref) => (ref === null ? [] : [ref.id])),
    )
  return { named, listed: () => lists }
}

describe("an address someone wrote", () => {
  it.effect(
    "costs nothing when it is not one of Slack: no list of channels or threads is made",
    () =>
      Effect.gen(function* () {
        const { named, listed } = setup()
        for (let n = 0; n < 100; n++) {
          assert.deepStrictEqual(yield* named(`https://ci.example/builds/${n}`), [])
        }
        assert.strictEqual(listed(), 0)
      }),
  )

  it.effect("names a channel I follow or a thread Claude may read, as its id does", () =>
    Effect.gen(function* () {
      const { named } = setup()
      for (const text of [LINK, ` ${THREAD} `]) assert.deepStrictEqual(yield* named(text), [THREAD])
      for (const text of [
        INCIDENTS,
        "#incidents",
        `https://acme.slack.com/archives/${INCIDENTS}/`,
      ]) {
        assert.deepStrictEqual(yield* named(text), [INCIDENTS])
      }
      for (const text of [
        "#backend",
        "C0BACKEND",
        "C0BACKEND:1766484000.000100",
        "D0ANA:1766484000.000100",
        LINK.replace("acme", "globex"),
        LINK.replace(INCIDENTS, "C0BACKEND"),
      ]) {
        assert.deepStrictEqual(yield* named(text), [], text)
      }
    }),
  )
})
