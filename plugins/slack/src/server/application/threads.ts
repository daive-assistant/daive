import { Refused, type Text } from "@daive/sdk/contracts"
import type { Connection } from "@daive/sdk/server"
import { Clock, Effect, Stream, SubscriptionRef } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { stateOf, type ThreadView, threadIdOf, threadOfLink } from "../../shared/index.ts"
import type { SlackConnection } from "../adapters/web.ts"
import { feedOf } from "../domain/feed.ts"
import {
  channelIn,
  channelOfThreadId,
  isOpen,
  type Known,
  messagesIn,
  shownOf,
  type Thread,
  type ThreadRead,
  threadsOf,
} from "../domain/threads.ts"
import type { SlackFeed } from "./feed.ts"
import { unreadTextOf } from "./history.ts"
import type { FollowedChannel, FollowedChannels } from "./kind.ts"
import { JUST_READ_MS, type OpenedThreads, type ReadThread } from "./opened.ts"

/** How often a thread is read again while its page shows. */
const EVERY = "60 seconds"

/** How long what changes stays quiet before the threads are listed again. */
const QUIET = "200 millis"

/** The threads Claude may read, and the page of one. */
export interface Threads {
  /** Whether Claude may read the thread `id` now. */
  readonly isOpen: (id: string) => Effect.Effect<boolean>
  /**
   * The thread `text` names by its id or its address in Slack, when Claude may read it. A text that
   * names none costs nothing: the catalog asks it of every address someone writes, again and again.
   */
  readonly named: (text: string) => Effect.Effect<string | null>
  readonly now: Effect.Effect<ReadonlyArray<Thread>>
  /** At once, then on every change. */
  readonly changes: Stream.Stream<ReadonlyArray<Thread>>
  /**
   * Opens the thread `link` shows, my gesture and nobody else's: read at once, or refused with why.
   * Its id.
   */
  readonly open: (link: string) => Effect.Effect<string, Refused>
  /**
   * The thread `id`, read when the watch starts and every minute, if Claude may read it by then: a
   * page opens nothing. Once read it goes on, even answered meanwhile.
   */
  readonly watch: (id: string) => Stream.Stream<ThreadView>
}

const refused = (message: Text) => new Refused({ message })

const same = <A>(a: A, b: A) => JSON.stringify(a) === JSON.stringify(b)

const workspacesOf = (channels: ReadonlyArray<FollowedChannel>): Known["followed"] =>
  new Map(channels.map(({ id, watch }) => [id, watch.workspace]))

export const makeThreads = (parts: {
  readonly connection: Connection<SlackConnection>
  readonly feed: SlackFeed
  readonly opened: OpenedThreads
  readonly followed: FollowedChannels
  readonly read: ReadThread
}): Threads => {
  const { connection, feed, opened, followed, read } = parts

  const known: Effect.Effect<Known> = Effect.gen(function* () {
    return {
      state: yield* feed.now,
      opened: yield* opened.now,
      followed: workspacesOf(yield* followed.now),
    }
  })
  const knowns: Stream.Stream<Known> = Stream.zipLatestAll(
    feed.states,
    opened.changes,
    followed.changes,
  ).pipe(
    Stream.map(([state, threads, channels]) => ({
      state,
      opened: threads,
      followed: workspacesOf(channels),
    })),
  )

  const named: Threads["named"] = (text) =>
    Effect.gen(function* () {
      const typed = text.trim()
      const { place } = yield* feed.now
      const link = place === null ? null : threadOfLink(typed, place.space)
      const id = link?._tag === "Thread" ? threadIdOf(link.channel, link.ts) : typed
      return channelIn(id) !== null && isOpen(yield* known, id) ? id : null
    })

  const open: Threads["open"] = (link) =>
    Effect.gen(function* () {
      const slack = yield* connection.current.pipe(
        Effect.mapError(({ message }) => refused(message)),
      )
      const { place } = yield* feed.now
      if (place === null) return yield* refused(M.text("thread.notReadYet"))
      const found = threadOfLink(link, place.space)
      switch (found._tag) {
        case "NotALink":
          return yield* refused(M.text("open.notALink"))
        case "Direct":
          return yield* refused(M.text("open.direct"))
        case "OtherSpace":
          return yield* refused(M.text("open.otherSpace", { workspace: place.space.name }))
      }
      const { channel } = found
      const where = place.channels.get(channel)
      if (where === undefined) return yield* refused(M.text("thread.unseen"))
      const given = yield* read(slack, threadIdOf(channel, found.ts)).pipe(
        Effect.mapError((error) => refused(unreadTextOf(connection, error, where.private))),
      )
      if (given.messages.length === 0) return yield* refused(M.text("thread.unseen"))
      yield* opened.open(place.space.id, given)
      return given.id
    })

  const watch: Threads["watch"] = (id) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const page = yield* SubscriptionRef.make<{
          readonly read: ThreadRead | null
          readonly problem: Text | null
        }>({ read: null, problem: null })
        let wasOpen = false

        const readNow = Effect.gen(function* () {
          const now = yield* known
          if (!wasOpen && !isOpen(now, id)) return
          wasOpen = true
          const last = now.opened.get(id)?.read ?? null
          if (last !== null && (yield* Clock.currentTimeMillis) - last.at < JUST_READ_MS) {
            return yield* SubscriptionRef.set(page, { read: last, problem: null })
          }
          const isPrivate = now.state.place?.channels.get(channelOfThreadId(id))?.private === true
          yield* connection.current.pipe(
            Effect.mapError(({ message }) => message),
            Effect.flatMap((slack) =>
              Effect.mapError(read(slack, id), (error) =>
                unreadTextOf(connection, error, isPrivate),
              ),
            ),
            Effect.matchEffect({
              onFailure: (problem) =>
                SubscriptionRef.update(page, (held) => ({ ...held, problem })),
              onSuccess: (read) => SubscriptionRef.set(page, { read, problem: null }),
            }),
          )
        })

        const opens = knowns.pipe(
          Stream.map((now) => isOpen(now, id)),
          Stream.changes,
          Stream.filter((one) => one),
        )
        yield* Stream.merge(opens, Stream.drop(Stream.tick(EVERY), 1)).pipe(
          Stream.runForEach(() => readNow),
          Effect.forkScoped,
        )

        return Stream.zipLatestWith(knowns, SubscriptionRef.changes(page), (now, own) => {
          const { state } = now
          const [byPage, bySource] = [own.read, now.opened.get(id)?.read ?? null]
          const last = (byPage?.at ?? 0) >= (bySource?.at ?? 0) ? byPage : bySource
          const isListed = isOpen(now, id)
          const messages = isListed || last !== null ? messagesIn(state, id, last) : []
          const row = state.threads.get(id)
          const shown = shownOf(messages)
          const { people, channels } = feedOf({
            ...state,
            messages: shown.messages,
            threads: new Map(),
          })
          const channel = channelOfThreadId(id)
          const where = state.place?.channels.get(channel)
          return {
            id,
            channel,
            open: isListed,
            state: stateOf(row),
            from: row?.from ?? null,
            ...shown,
            readAt: last?.at ?? null,
            problem: own.problem,
            people,
            channels: where === undefined ? channels : { ...channels, [channel]: where },
          } satisfies ThreadView
        }).pipe(Stream.changesWith(same))
      }),
    )

  return {
    isOpen: (id) => Effect.map(known, (now) => isOpen(now, id)),
    named,
    now: Effect.map(known, threadsOf),
    changes: knowns.pipe(Stream.debounce(QUIET), Stream.map(threadsOf), Stream.changesWith(same)),
    open,
    watch,
  }
}
