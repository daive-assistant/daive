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
import { Clock, Effect, Exit, Option, Queue, Schema, type Scope, Stream } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import {
  ChannelRow,
  CURSOR_ID,
  CursorRow,
  LIVE_KEY,
  type LiveParams,
  msOfTs,
  SlackPlugin,
  type ThreadEvent,
} from "../../shared/index.ts"
import { InBackground, MAX_PAGES, type SlackConnection, type SlackWeb } from "../adapters/web.ts"
import { ChannelsAnswer, channelRowOf, channelTypesOf } from "../domain/answers.ts"
import { MISSING_SCOPE } from "../domain/errors.ts"
import { type FeedState, type Intent, movedThreadsOf } from "../domain/feed.ts"
import type { Written } from "../domain/message.ts"
import { feedChannelsOf, type SlackFeed } from "./feed.ts"
import { CLOCKS_MS, type SlackHistory, THREADS_FROM_MS } from "./history.ts"
import type { Notices } from "./notices.ts"
import type { Told } from "./told.ts"
import type { Watches } from "./Watches.ts"

/** How often Slack is asked for the channels I am in, and what was written in those I follow. */
const EVERY_MS = 10 * 60_000

/** How long Slack is left alone when it did not answer and the live connection still speaks. */
const AGAIN_MS = 60_000

/** How far back a channel I follow is read again, at most. */
const CATCH_UP_MS = 7 * 24 * 60 * 60_000

/** The threads of a channel read again, at most: the last to move, and the older ones known. */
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

/** Slack did not answer as it does, which passes: not a token, a right or a vault in the way. */
const isPassing = ({ reason, retryAfterMs }: RemoteError): boolean =>
  reason === "unreachable" ||
  reason === "failed" ||
  reason === "unexpected" ||
  // One that says how long to wait is the core's to wait for.
  (reason === "limited" && retryAfterMs === undefined)

/** The people `state`'s threads name, by the names known so far. */
const peopleOf = ({ threads, people }: FeedState) =>
  [...new Set(Array.from(threads.values(), ({ from }) => from))].flatMap((id) => {
    const name = id === null ? undefined : people.get(id)
    return id === null || name === undefined ? [] : [{ id, data: { name } }]
  })

export interface Live {
  readonly source: DataSourceHandle<LiveParams>
  /** The live connection opened, `alone` to be told or not: the next read asks Slack. */
  readonly opened: (alone: boolean) => Effect.Effect<void>
  /** It ended. */
  readonly closed: Effect.Effect<void>
  /**
   * What Daive itself just wrote in Slack: heard at once, whether or not the live connection says
   * it, then written and told on its own.
   */
  readonly wrote: (said: Written) => Effect.Effect<void>
}

/**
 * The source `live`: where I am, who I am there, the channels I am in, and what happens in them.
 *
 * Slack is asked at the opening of the source and of the live connection, then every 10 minutes, or
 * when I ask: the channels I am in, and what was written since the last time in those I follow,
 * which the feed hears as it hears the rest. The first read of a channel tells nothing of it.
 *
 * The channels I follow are read again beside the reads of the source, one after the other: that
 * may take minutes, and what the live connection says meanwhile is written and told as ever. One
 * that could not be read keeps its place, and is read from there the next time.
 *
 * Slack not answering for a moment does not stop what the live connection says either: the source
 * goes on writing it, and asks again a little later.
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
  readonly told: Told
  readonly notices: Pick<Notices, "asked">
}): Effect.Effect<Live, never, Store | Journal | Scope.Scope> =>
  Effect.gen(function* () {
    const { web, connection, feed, history, watches, told, notices } = parts
    const store = yield* Store
    const journal = yield* Journal
    const scope = yield* Effect.scope
    /** When Slack was asked last, `null` when the next read is to ask it. */
    let askedAt: number | null = null
    /**
     * The live connection while it is open: whether it is alone to be told, and the channels read
     * again since it opened, where nothing was missed of the older threads.
     */
    let link: { readonly alone: boolean; readonly caughtUp: Set<string> } | null = null
    /** The channels to read again, each with since when, and what tells there are some. */
    const toCatchUp = new Map<string, number>()
    const bell = yield* Queue.sliding<void>(1)
    /** When each channel was last read again, ahead of the store's rows. */
    const caughtUpAt = new Map<string, number>()
    /** The read asked for is the one that writes what a channel read again held. */
    let isTelling = false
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

    /** Where I am, who I am there, and the channels I am in, asked of Slack. */
    const askWhere = (slack: SlackConnection) =>
      Effect.gen(function* () {
        const identity = yield* web.identity(slack)
        const { pages, truncated } = yield* web.pages(
          slack,
          "users.conversations",
          { types: channelTypesOf(identity.scopes), exclude_archived: true },
          ChannelsAnswer,
        )
        return { ...identity, listed: pages.flatMap((page) => page.channels), truncated }
      })

    /**
     * Where I am and the channels I am in, asked of Slack, with everything the feed holds. Has the
     * channels I follow read again when it `catchesUp`.
     */
    const whole = (
      now: number,
      before: CursorRow | null,
      known: ReadContext["known"],
      catchesUp: boolean,
    ) =>
      Effect.gen(function* () {
        const slack = yield* connection.current.pipe(
          Effect.mapError(({ message }) => new SourceFailed({ message, transport: false })),
        )
        const answer = yield* Effect.result(askWhere(slack))
        if (answer._tag === "Failure") {
          const error = answer.failure
          // Failing, the source would write nothing of what the live connection says.
          if (before === null || link === null || !isPassing(error)) return yield* failedOf(error)
          yield* Effect.logWarning("Slack did not say where I am: what it says live is kept").pipe(
            Effect.annotateLogs({ code: error.code ?? error.reason }),
          )
          // Unless the connection opened again meanwhile, which has Slack asked at once.
          if (askedAt === now) askedAt = now - EVERY_MS + AGAIN_MS
          return yield* heardSince(before, known)
        }
        const { space, me, scopes, listed, truncated } = answer.success
        const isSame = before?.space.id === space.id && before.me.id === me.id
        if (!isSame) {
          toCatchUp.clear()
          caughtUpAt.clear()
        }
        const held = isSame ? yield* heldChannels(known) : new Map<string, ChannelRow>()
        const followed = watches.now().watches
        /** Until when a channel I follow was read: until now when I did not follow it before. */
        const readUntil = (id: string) => {
          if (!followed.has(id)) return null
          const until = held.get(id)?.caughtUpAt ?? null
          return until === null ? now : Math.max(until, caughtUpAt.get(id) ?? 0)
        }
        const found = listed.map(
          (one) => [one.id, channelRowOf(one, held.get(one.id), readUntil(one.id))] as const,
        )
        // Cut short, the list does not say what I left.
        const channels = truncated ? new Map([...held, ...found]) : new Map(found)
        yield* feed.placed({ space, me, channels: feedChannelsOf(channels) })
        if (catchesUp) {
          for (const [id, { caughtUpAt: until }] of channels) {
            // One I follow since this read has no past to tell.
            if (until === null || (held.get(id)?.caughtUpAt ?? null) === null) continue
            toCatchUp.set(id, Math.max(until - CLOCKS_MS, now - CATCH_UP_MS))
          }
          yield* Queue.offer(bell, undefined)
        }
        const state = yield* feed.now
        given = new Set(state.intents)
        return {
          full: !truncated,
          rows: {
            channel: found.map(([id, data]) => ({ id, data: withLast(id, data, state.intents) })),
            thread: Array.from(state.threads, ([id, data]) => ({ id, data })),
            person: peopleOf(state),
            cursor: [{ id: CURSOR_ID, data: { space, me, scopes, heardAt: state.heardAt } }],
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
          // Rather than again and again: the read that tells what was caught up catches up nothing.
          const catchesUp = isDue || !isTelling
          return yield* whole(now, first ? null : cursor, known, catchesUp).pipe(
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
          /** The threads news was recorded of, each with the last of it that asks me something. */
          const asked = new Map<string, Exclude<ThreadEvent, "answered">>()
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
              yield* told.recorded(channel)
            }
            if (thread === null || event === null) continue
            const isNew = yield* journal.append(SlackPlugin.events.thread.byName(event.name), {
              id: thread,
              key: event.key,
              data: {
                private: event.private,
                ...(event.from === null ? {} : { from: event.from }),
              },
            })
            // Someone else's words always, even heard while a reply of mine is on its way.
            if (isNew && event.name !== "answered") asked.set(thread, event.name)
          }
          for (const [thread, name] of asked) yield* notices.asked(name, thread)
        }),
    })

    /** Writes what the feed was given outside of the live connection, and tells it. */
    const tell = Effect.gen(function* () {
      isTelling = true
      yield* source.refresh(LIVE_KEY).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            isTelling = false
          }),
        ),
      )
    })

    /**
     * What was written since `since` in a channel I follow, for the feed to hear, then written and
     * told. Its older threads, one request each, are asked for only when the live connection may
     * have missed something of them. What Slack does not give holds nothing else back: the channel
     * stays where it was, and is read from there the next time.
     */
    const catchUp = (channel: string, since: number) =>
      Effect.gen(function* () {
        const slack = yield* connection.optional
        if (slack === null) return
        const at = yield* Clock.currentTimeMillis
        const during = link
        const isSafe = during?.alone === true && during.caughtUp.has(channel)
        const olderThreads = isSafe
          ? []
          : movedThreadsOf(yield* feed.now, channel, yield* told.of(channel))
              .filter(({ ts }) => msOfTs(ts) <= since - THREADS_FROM_MS)
              .slice(0, OLDER_THREADS_MAX)
              .map(({ ts }) => ts)
        const { messages } = yield* history
          .since(slack, {
            channel,
            since,
            olderThreads,
            maxPages: MAX_PAGES,
            maxThreads: THREADS_MAX,
          })
          .pipe(Effect.provideService(InBackground, true))
        const isNews = yield* feed.caughtUp(messages)
        caughtUpAt.set(channel, at)
        during?.caughtUp.add(channel)
        if (isNews) yield* tell
      }).pipe(
        Effect.catch(({ code, reason }) =>
          Effect.logWarning("A channel I follow could not be read again").pipe(
            Effect.annotateLogs({ code: code ?? reason }),
          ),
        ),
        // The next ones are still to be read. What it died of may quote a message.
        Effect.catchDefect(() => Effect.logError("Reading a channel I follow again died: a bug")),
      )
    yield* Effect.gen(function* () {
      yield* Queue.take(bell)
      // One asked for meanwhile, the same or another, has its turn too.
      for (const [channel, since] of toCatchUp) {
        toCatchUp.delete(channel)
        yield* catchUp(channel, since)
      }
    }).pipe(Effect.forever, Effect.forkScoped)

    const follow = Effect.gen(function* () {
      const slack = yield* connection.optional
      if (slack === null) {
        toCatchUp.clear()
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
      opened: (alone) =>
        Effect.sync(() => {
          link = { alone, caughtUp: new Set() }
          askedAt = null
        }),
      closed: Effect.sync(() => {
        link = null
      }),
      // Read again even when it was heard already: until then, all that moves in its thread counts
      // as Daive's own.
      wrote: (said) => Effect.andThen(feed.caughtUp([said]), Effect.forkIn(tell, scope)),
    }
  })
