import {
  type Batch,
  type Connection,
  type DataSourceHandle,
  Journal,
  type ReadContext,
  type RemoteError,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Clock, Effect, Exit, Option, Schema, type Scope, Stream } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import {
  ChannelRow,
  CURSOR_ID,
  CursorRow,
  LIVE_KEY,
  type LiveParams,
  SlackPlugin,
  tsOfThreadId,
} from "../../shared/index.ts"
import { MAX_PAGES, type SlackConnection, type SlackWeb } from "../adapters/web.ts"
import { ChannelsAnswer, channelRowOf, channelTypesOf } from "../domain/answers.ts"
import { MISSING_SCOPE } from "../domain/errors.ts"
import type { FeedState, Intent } from "../domain/feed.ts"
import { feedChannelsOf, type SlackFeed } from "./feed.ts"
import type { SlackHistory } from "./history.ts"
import type { Watches } from "./Watches.ts"

/** How often Slack is asked for the channels I am in, and what was written in those I follow. */
const EVERY_MS = 10 * 60_000

/** How far back a channel I follow is read again, at most. */
const CATCH_UP_MS = 7 * 24 * 60 * 60_000

/** What this machine's clock and Slack's may disagree by: what is read twice is told once. */
const CLOCKS_MS = 2 * 60_000

/** The threads of a channel read again, at most: the last to move, and those that concern me. */
const THREADS_MAX = 100
const OLDER_THREADS_MAX = 20

const decodeChannel = Schema.decodeUnknownOption(ChannelRow)
const decodeCursor = Schema.decodeUnknownOption(CursorRow)

/** The cursor's row, or `null` before the first read. */
export const readCursor: Effect.Effect<CursorRow | null, never, Store> = Effect.gen(function* () {
  const row = yield* (yield* Store).get("cursor", CURSOR_ID)
  return Option.getOrNull(Option.flatMap(row, ({ data }) => decodeCursor(data)))
})

/** `data`, with the last message heard in the channel. */
const withLast = (id: string, data: ChannelRow, intents: ReadonlyArray<Intent>): ChannelRow => {
  const lastTs = intents.reduce(
    (last, { channel, ts }) =>
      channel === id && ts !== null && (last === null || ts > last) ? ts : last,
    data.lastTs,
  )
  return lastTs === data.lastTs ? data : { ...data, lastTs }
}

/** The people `state`'s threads name, by the names known so far. */
const peopleOf = ({ threads, people }: FeedState) =>
  [...new Set(Array.from(threads.values(), ({ from }) => from))].flatMap((id) => {
    const name = id === null ? undefined : people.get(id)
    return id === null || name === undefined ? [] : [{ id, data: { name } }]
  })

export interface Live {
  readonly source: DataSourceHandle<LiveParams>
  /** The connection opened: the next read asks Slack. */
  readonly opened: Effect.Effect<void>
}

/**
 * The source `live`: where I am, who I am there, the channels I am in, and what happens in them.
 *
 * Slack is asked at the opening of the source and of the live connection, then every 10 minutes, or
 * when I ask: the channels I am in, and what was written since the last time in those I follow,
 * which the feed hears as it hears the rest. The first read of a channel tells nothing of it.
 *
 * Every other read writes what the feed heard since, and asks Slack for nothing: a signal may bring
 * one every few seconds. What was heard leaves the feed once its rows are written, and is told
 * then, unless the read is the first.
 */
export const makeLive = (parts: {
  readonly web: SlackWeb
  readonly connection: Connection<SlackConnection>
  readonly feed: SlackFeed
  readonly history: SlackHistory
  readonly watches: Watches
}): Effect.Effect<Live, never, Store | Journal | Scope.Scope> =>
  Effect.gen(function* () {
    const { web, connection, feed, history, watches } = parts
    const store = yield* Store
    const journal = yield* Journal
    /** When Slack was asked last, `null` when the next read is to ask it. */
    let askedAt: number | null = null
    /** What the read under way gave of the feed. */
    let given: ReadonlySet<Intent> = new Set()

    /** `users.conversations` asks for `channels:read` whatever it lists. */
    const failedOf = (error: RemoteError) =>
      error.code === MISSING_SCOPE
        ? new SourceFailed({
            message: M.text("scope.missing", { scope: "channels:read" }),
            transport: false,
          })
        : connection.sourceFailedOf(error)

    const heldChannels = (known: ReadContext["known"]) =>
      Effect.map(
        known("channel"),
        (rows) =>
          new Map(
            rows.flatMap((row) =>
              Option.toArray(decodeChannel(row.data)).map(
                (data) => [String(row.id), data] as const,
              ),
            ),
          ),
      )

    const heldCursor = (known: ReadContext["known"]) =>
      Effect.map(known("cursor"), ([row]) =>
        row === undefined ? null : Option.getOrNull(decodeCursor(row.data)),
      )

    /** The threads the store holds and the feed no longer does. */
    const goneOf = (state: FeedState, known: ReadContext["known"]) =>
      Effect.map(known("thread"), (rows) =>
        rows.map((row) => String(row.id)).filter((id) => !state.threads.has(id)),
      )

    /** What the feed heard since the last read, without a request. */
    const heardSince = (cursor: CursorRow, known: ReadContext["known"]) =>
      Effect.gen(function* () {
        const state = yield* feed.now
        const { intents } = state
        const channels = yield* heldChannels(known)
        given = new Set(intents)
        const touched = new Set(intents.map((one) => one.channel))
        const threads = new Set(intents.flatMap(({ thread }) => (thread === null ? [] : [thread])))
        return {
          full: false,
          rows: {
            channel: [...touched].flatMap((id) => {
              const held = channels.get(id)
              return held === undefined ? [] : [{ id, data: withLast(id, held, intents) }]
            }),
            thread: [...threads].flatMap((id) => {
              const data = state.threads.get(id)
              return data === undefined ? [] : [{ id, data }]
            }),
            person: peopleOf(state),
            cursor: [{ id: CURSOR_ID, data: { ...cursor, heardAt: state.heardAt } }],
          },
          gone: { thread: yield* goneOf(state, known) },
        } satisfies Batch
      })

    /**
     * What was written since `since` in a channel I follow, for the feed to hear. One Slack no
     * longer gives is left as it is: the others are not held back by it.
     */
    const catchUp = (slack: SlackConnection, channel: string, since: number) =>
      Effect.gen(function* () {
        const { threads } = yield* feed.now
        const olderThreads = [...threads.entries()]
          .filter(([, row]) => row.channel === channel)
          .toSorted(([, a], [, b]) => (a.lastTs < b.lastTs ? 1 : -1))
          .slice(0, OLDER_THREADS_MAX)
          .map(([id]) => tsOfThreadId(id))
        const { messages } = yield* history.since(slack, {
          channel,
          since,
          olderThreads,
          maxPages: MAX_PAGES,
          maxThreads: THREADS_MAX,
        })
        yield* feed.caughtUp(messages)
      }).pipe(
        Effect.catchIf(
          ({ reason }) => reason === "missing" || reason === "forbidden",
          ({ code }) =>
            Effect.logWarning("A channel I follow could not be read again").pipe(
              Effect.annotateLogs({ code }),
            ),
        ),
      )

    /** Where I am and the channels I am in, asked of Slack, with everything the feed holds. */
    const whole = (now: number, before: CursorRow | null, known: ReadContext["known"]) =>
      Effect.gen(function* () {
        const slack = yield* connection.current.pipe(
          Effect.mapError(({ message }) => new SourceFailed({ message, transport: false })),
        )
        const held = yield* heldChannels(known)
        const followed = watches.now().watches
        const { space, me, scopes } = yield* web.identity(slack).pipe(Effect.mapError(failedOf))
        const { pages, truncated } = yield* web
          .pages(
            slack,
            "users.conversations",
            { types: channelTypesOf(scopes), exclude_archived: true },
            ChannelsAnswer,
          )
          .pipe(Effect.mapError(failedOf))
        const found = pages
          .flatMap((page) => page.channels)
          .map(
            (one) => [one.id, channelRowOf(one, held.get(one.id), followed.has(one.id))] as const,
          )
        // Cut short, the list does not say what I left.
        const channels = truncated ? new Map([...held, ...found]) : new Map(found)
        yield* feed.placed({ space, me, channels: feedChannelsOf(channels) })
        const caughtUpAt =
          before !== null && before.space.id === space.id && before.me.id === me.id
            ? before.caughtUpAt
            : null
        if (caughtUpAt !== null) {
          const since = Math.max(caughtUpAt - CLOCKS_MS, now - CATCH_UP_MS)
          for (const [id, { followed: isFollowed }] of channels) {
            // One I follow since the last read has no past to tell.
            if (isFollowed && held.get(id)?.followed === true) {
              yield* catchUp(slack, id, since).pipe(Effect.mapError(failedOf))
            }
          }
        }
        const state = yield* feed.now
        given = new Set(state.intents)
        return {
          full: !truncated,
          rows: {
            channel: found.map(([id, data]) => ({ id, data: withLast(id, data, state.intents) })),
            thread: Array.from(state.threads, ([id, data]) => ({ id, data })),
            person: peopleOf(state),
            cursor: [
              {
                id: CURSOR_ID,
                data: { space, me, scopes, heardAt: state.heardAt, caughtUpAt: now },
              },
            ],
          },
          ...(truncated ? { gone: { thread: yield* goneOf(state, known) } } : {}),
        } satisfies Batch
      })

    const source = yield* store.source<LiveParams>("live", {
      read: (_, { known, first, asked }) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const cursor = yield* heldCursor(known)
          const isDue = askedAt === null || now - askedAt >= EVERY_MS
          if (cursor !== null && !first && !asked && !isDue) return yield* heardSince(cursor, known)
          askedAt = now
          return yield* whole(now, first ? null : cursor, known).pipe(
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (Exit.isFailure(exit)) askedAt = null
              }),
            ),
          )
        }),
      // What Slack says of a row it said on the connection: there is nothing more to ask it.
      readRows: (_, _rows, { known }) =>
        Effect.gen(function* () {
          const cursor = yield* heldCursor(known)
          return cursor === null ? null : yield* heardSince(cursor, known)
        }),
      applied: ({ first }) =>
        Effect.gen(function* () {
          const written = given
          given = new Set()
          yield* feed.written(written)
          // What the first read finds is where things stand.
          if (first) return
          for (const { channel, thread, message, event } of written) {
            if (message !== null) {
              yield* journal.append(SlackPlugin.events.channel.message, {
                id: channel,
                key: message.key,
                data: {
                  channel,
                  thread: message.thread,
                  mine: message.mine,
                  bot: message.bot,
                  for_me: message.forMe,
                  ...(message.from === null ? {} : { from: message.from }),
                },
              })
            }
            if (thread === null || event === null) continue
            yield* journal.append(SlackPlugin.events.thread.byName(event.name), {
              id: thread,
              key: event.key,
              data: {
                private: event.private,
                ...(event.from === null ? {} : { from: event.from }),
              },
            })
          }
        }),
    })

    const follow = Effect.gen(function* () {
      const slack = yield* connection.optional
      if (slack === null) {
        yield* feed.forget
        return yield* source.close(LIVE_KEY)
      }
      yield* source.open(LIVE_KEY, { url: slack.url }, { everyMs: EVERY_MS })
    })
    yield* follow
    yield* connection.changes.pipe(
      Stream.runForEach(() => Effect.andThen(follow, source.refresh(LIVE_KEY))),
      Effect.forkScoped,
    )
    // A channel I follow from now on is known as such at once, one I no longer do too.
    yield* watches.changes.pipe(
      Stream.map(({ watches }) => [...watches.keys()].toSorted().join(" ")),
      Stream.changes,
      Stream.drop(1),
      Stream.runForEach(() => source.refresh(LIVE_KEY)),
      Effect.forkScoped,
    )
    return {
      source,
      opened: Effect.sync(() => {
        askedAt = null
      }),
    }
  })
