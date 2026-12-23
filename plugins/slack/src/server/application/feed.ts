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
import { ChannelRow, CursorRow, type Feed, PersonRow, ThreadRow } from "../../shared/index.ts"
import type { SlackConnection, SlackWeb } from "../adapters/web.ts"
import { nameOf, UserAnswer } from "../domain/answers.ts"
import {
  alive,
  type FeedState,
  feedOf,
  heard,
  type Intent,
  isSameFeed,
  NOTHING,
  opened,
  type Place,
  placed,
  withoutIntents,
  withoutPastThreads,
} from "../domain/feed.ts"
import { saidIn } from "../domain/message.ts"
import { mentionsOf } from "../domain/reason.ts"

/**
 * What happens in Slack, in memory: what the live connection says is shown at once (`changes`), and
 * waits here, as references, until the source `live` has written it. The words go no further than
 * here and the page.
 */
export interface SlackFeed {
  /** What is in memory at once, then on every change; one who reads slowly skips to the last. */
  readonly changes: Stream.Stream<Feed>
  readonly now: Effect.Effect<FeedState>
  /** The connection opened. */
  readonly opened: Effect.Effect<void>
  /** Slack said something, whatever it was. */
  readonly alive: Effect.Effect<void>
  /** Hears an event of Slack: the rows it changes, none when the store has nothing to learn. */
  readonly heard: (event: unknown) => Effect.Effect<ReadonlyArray<RowRef>>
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
}): Effect.Effect<SlackFeed, never, Store | Scope.Scope> =>
  Effect.gen(function* () {
    const { web, connection } = parts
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

    /** Has the names nobody asked for yet read, beside what is heard: a name is waited for by no one. */
    const nameAll = (ids: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        const { people } = yield* SubscriptionRef.get(state)
        // An app that writes has an id of its own (`B…`), which names nobody.
        const unknown = ids.filter((id) => /^[UW]/.test(id) && !people.has(id) && !asked.has(id))
        for (const id of unknown) asked.add(id)
        yield* Effect.forEach(unknown, (id) => Effect.forkIn(askName(id), scope), { discard: true })
      })

    const onNow = (f: (held: FeedState, now: number) => FeedState) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        SubscriptionRef.update(state, (held) => f(held, now)),
      )

    return {
      changes: SubscriptionRef.changes(state).pipe(
        Stream.changesWith(isSameFeed),
        Stream.buffer({ capacity: 1, strategy: "sliding" }),
        Stream.map(feedOf),
      ),
      now: SubscriptionRef.get(state),
      opened: onNow(opened),
      alive: onNow(alive),
      heard: (event) =>
        Effect.gen(function* () {
          const said = saidIn(event)
          if (said === null) return []
          const intent = yield* SubscriptionRef.modify(state, (held) => {
            const after = heard(held, said)
            return [after.intent, after.state]
          })
          if (said._tag === "Written") {
            const { messages } = yield* SubscriptionRef.get(state)
            // Dropped, it names nobody the page shows.
            if (messages.some((one) => one.channel === said.channel && one.ts === said.ts)) {
              yield* nameAll([...(said.from === null ? [] : [said.from]), ...mentionsOf(said.text)])
            }
          }
          if (intent === null) return []
          return [
            { kind: "channel", id: intent.channel },
            ...(intent.thread === null ? [] : [{ kind: "thread", id: intent.thread }]),
          ]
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
