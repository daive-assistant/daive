import { type Connection, type RowRef, Store } from "@daive/sdk/server"
import {
  Clock,
  Effect,
  Option,
  Schema,
  type Scope,
  Semaphore,
  Stream,
  Struct,
  SubscriptionRef,
} from "effect"
import {
  ChannelRow,
  CursorRow,
  type Feed,
  type FeedMessage,
  JoinedChannel,
  PersonRow,
  ThreadRow,
  threadIdOf,
} from "../../shared/index.ts"
import type { SlackConnection, SlackWeb } from "../adapters/web.ts"
import { nameOf, UserAnswer } from "../domain/answers.ts"
import {
  alive,
  bounded,
  type FeedState,
  feedOf,
  heard,
  type Intent,
  isSameFeed,
  NOTHING,
  opened,
  type Place,
  placed,
  threadRead,
  withoutIntents,
  withoutPastThreads,
} from "../domain/feed.ts"
import { namedIn } from "../domain/given.ts"
import { saidIn, type Written } from "../domain/message.ts"

/**
 * What happens in Slack, in memory: what the live connection says is shown at once (`changes`), and
 * waits here, as references, until the source `live` has written it. The words go no further than
 * here and the page.
 */
export interface SlackFeed {
  /** What is in memory at once, then on every change; one who reads slowly skips to the last. */
  readonly changes: Stream.Stream<Feed>
  readonly now: Effect.Effect<FeedState>
  /** The channels I am in, by name, at once, then on every change; `null` before Slack said it. */
  readonly joined: Stream.Stream<ReadonlyArray<JoinedChannel> | null>
  /** `now` at once, then on every change of what a page shows; skips to the last, as `changes`. */
  readonly states: Stream.Stream<FeedState>
  /** The connection opened. */
  readonly opened: Effect.Effect<void>
  /** Slack said something, whatever it was. */
  readonly alive: Effect.Effect<void>
  /** Hears an event of Slack: the rows it changes, none when the store has nothing to learn. */
  readonly heard: (event: unknown) => Effect.Effect<ReadonlyArray<RowRef>>
  /**
   * What a channel I follow was found to hold, the oldest first: heard as what the live connection
   * says, once each. Whether the store has something to learn of it.
   */
  readonly caughtUp: (said: ReadonlyArray<Written>) => Effect.Effect<boolean>
  /** The whole thread `id` was read: its messages, as a page shows them. Nothing of it is told. */
  readonly threadRead: (
    id: string,
    said: ReadonlyArray<Written>,
  ) => Effect.Effect<ReadonlyArray<FeedMessage>>
  /** The names of `ids`, asked of Slack when nobody knows them; one it does not give is left out. */
  readonly named: (ids: ReadonlyArray<string>) => Effect.Effect<ReadonlyMap<string, string>>
  /** Slack said where I am: what the feed holds by then, without the threads that are past. */
  readonly placed: (place: Place) => Effect.Effect<FeedState>
  /** These are in the store. */
  readonly written: (intents: ReadonlySet<Intent>) => Effect.Effect<void>
  /** I am connected to nothing any more. */
  readonly forget: Effect.Effect<void>
}

/** The rows of `kind`, by id, that still read. */
const rowsOf = <A>(kind: string, schema: Schema.Codec<A, unknown>) =>
  Effect.gen(function* () {
    const decode = Schema.decodeUnknownOption(schema)
    const rows = yield* (yield* Store).rows({ kind })
    return new Map(
      rows.flatMap(({ id, data }) =>
        Option.toArray(decode(data)).map((row) => [String(id), row] as const),
      ),
    )
  })

/** Where an earlier run left it: every reference, and no message. */
const heldBefore: Effect.Effect<FeedState, never, Store> = Effect.gen(function* () {
  const [cursor] = (yield* rowsOf("cursor", CursorRow)).values()
  if (cursor === undefined) return NOTHING
  const channels = yield* rowsOf("channel", ChannelRow)
  const people = yield* rowsOf("person", PersonRow)
  return {
    ...NOTHING,
    place: { space: cursor.space, me: cursor.me, channels: feedChannelsOf(channels) },
    threads: yield* rowsOf("thread", ThreadRow),
    people: new Map([...people].map(([id, { name }]) => [id, name])),
    heardAt: cursor.heardAt,
  }
})

/** The channels I am in, by name; `null` before Slack said it. */
const joinedOf = ({ place }: FeedState): ReadonlyArray<JoinedChannel> | null =>
  place === null
    ? null
    : Array.from(place.channels, ([id, one]) => ({
        id,
        ...Struct.pick(one, ["name", "private", "shared"]),
      })).toSorted((a, b) => a.name.localeCompare(b.name))

const isSameJoined = Schema.toEquivalence(Schema.NullOr(Schema.Array(JoinedChannel)))

/** What the feed shows of the channels I am in. */
export const feedChannelsOf = (rows: Iterable<readonly [string, ChannelRow]>): Place["channels"] =>
  new Map(
    Array.from(rows, ([id, row]) => [
      id,
      Struct.pick(row, ["name", "private", "shared", "followed"]),
    ]),
  )

export const makeFeed = (parts: {
  readonly web: SlackWeb
  readonly connection: Connection<SlackConnection>
  /** The channels I follow, now. */
  readonly followed: () => ReadonlySet<string>
}): Effect.Effect<SlackFeed, never, Store | Scope.Scope> =>
  Effect.gen(function* () {
    const { web, connection, followed } = parts
    const scope = yield* Effect.scope
    const state = yield* SubscriptionRef.make(yield* heldBefore)
    /** Those Slack was asked the name of since it last said where I am: once each. */
    const asked = new Set<string>()
    const asking = yield* Semaphore.make(2)

    /** Asks Slack who `id` is. One it does not name is shown by their id. */
    const askName = (id: string) =>
      Effect.gen(function* () {
        const slack = yield* connection.optional
        if (slack === null) return
        const name = nameOf(yield* web.read(slack, "users.info", { user: id }, UserAnswer))
        yield* SubscriptionRef.update(state, (held) => ({
          ...held,
          people: new Map(held.people).set(id, name),
        }))
      }).pipe(asking.withPermits(1), Effect.ignore)

    /** Those of `ids` nobody asked the name of yet: whoever takes them asks. */
    const unnamed = (ids: ReadonlyArray<string>) =>
      Effect.map(SubscriptionRef.get(state), ({ people }) => {
        // An app that writes has an id of its own (`B…`), which names nobody.
        const unknown = [...new Set(ids)].filter(
          (id) => /^[UW]/.test(id) && !people.has(id) && !asked.has(id),
        )
        for (const id of unknown) asked.add(id)
        return unknown
      })

    /**
     * Has the names of who wrote `messages` and of who they name read, beside what is heard: a name
     * is waited for by no one.
     */
    const nameIn = (messages: Parameters<typeof namedIn>[0]) =>
      Effect.gen(function* () {
        const ids = yield* unnamed(namedIn(messages))
        yield* Effect.forEach(ids, (id) => Effect.forkIn(askName(id), scope), { discard: true })
      })

    /** Those of `said`: what was dropped names nobody the page shows. */
    const nameThoseOf = (said: ReadonlyArray<Written>) =>
      Effect.gen(function* () {
        const { messages } = yield* SubscriptionRef.get(state)
        const shown = new Set(messages.map((one) => one.id))
        yield* nameIn(said.filter((one) => shown.has(threadIdOf(one.channel, one.ts))))
      })

    const onNow = (f: (held: FeedState, now: number) => FeedState) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        SubscriptionRef.update(state, (held) => f(held, now)),
      )

    const states = SubscriptionRef.changes(state).pipe(
      Stream.changesWith(isSameFeed),
      Stream.buffer({ capacity: 1, strategy: "sliding" }),
    )

    return {
      states,
      changes: Stream.map(states, feedOf),
      now: SubscriptionRef.get(state),
      joined: states.pipe(
        Stream.changesWith((a, b) => a.place === b.place),
        Stream.map(joinedOf),
        Stream.changesWith(isSameJoined),
      ),
      opened: onNow(opened),
      alive: onNow(alive),
      heard: (event) =>
        Effect.gen(function* () {
          const said = saidIn(event)
          if (said === null) return []
          const [intent, isLosing] = yield* SubscriptionRef.modify(state, (held) => {
            const after = heard(held, said, followed())
            const next = bounded(after.state)
            return [[after.intent, held.untold === null && next.untold !== null] as const, next]
          })
          if (isLosing) {
            yield* Effect.logWarning(
              "Too much of Slack waits to be written: the oldest is left out",
            )
          }
          if (said._tag === "Written") yield* nameThoseOf([said])
          if (intent === null) return []
          return [
            { kind: "channel", id: intent.channel },
            ...(intent.thread === null ? [] : [{ kind: "thread", id: intent.thread }]),
          ]
        }),
      caughtUp: (said) =>
        SubscriptionRef.modify(state, (held) => {
          const after = said.reduce((before, one) => heard(before, one, followed()).state, held)
          return [after.intents !== held.intents, after]
        }).pipe(Effect.tap(() => nameThoseOf(said))),
      threadRead: (id, said) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          SubscriptionRef.modify(state, (held) => {
            const after = threadRead(held, id, said, now)
            return [after.messages, bounded(after.state)]
          }),
        ).pipe(Effect.tap(nameIn)),
      named: (ids) =>
        Effect.gen(function* () {
          yield* Effect.forEach(yield* unnamed(ids), askName, {
            concurrency: "unbounded",
            discard: true,
          })
          const { people } = yield* SubscriptionRef.get(state)
          return new Map(
            ids.flatMap((id) => {
              const name = people.get(id)
              return name === undefined ? [] : [[id, name] as const]
            }),
          )
        }),
      placed: (place) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          asked.clear()
          return yield* SubscriptionRef.updateAndGet(state, (held) =>
            withoutPastThreads(placed(held, place), now),
          )
        }),
      written: (intents) => SubscriptionRef.update(state, (held) => withoutIntents(held, intents)),
      forget: SubscriptionRef.set(state, NOTHING),
    }
  })
