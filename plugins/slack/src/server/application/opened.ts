import {
  type Batch,
  type Connection,
  type DataSourceHandle,
  type FileTooNew,
  PluginFiles,
  type RemoteError,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Clock, Effect, Schema, type Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { msOfTs, threadIdOf, tsOfThreadId } from "../../shared/index.ts"
import { InBackground, type SlackConnection } from "../adapters/web.ts"
import { KEPT_MS } from "../domain/thread.ts"
import { channelOfThreadId, type OpenedThread, type ThreadRead } from "../domain/threads.ts"
import type { SlackFeed } from "./feed.ts"
import type { SlackHistory } from "./history.ts"

/** The threads I opened, at most: past it, the one opened first goes. */
export const OPENED_MAX = 50

/** How often Slack is asked for each. */
const EVERY_MS = 10 * 60_000

/** One read this lately is not read again when its instance or its page opens. */
export const JUST_READ_MS = 30_000

/** The file that names them, in the plugin's data: which and when, never a word. */
export const OPENED_FILE = "opened.json"
const OpenedFile = Schema.Struct({
  version: Schema.Literal(1),
  threads: Schema.Array(
    Schema.Struct({ id: Schema.String, space: Schema.String, at: Schema.Number }),
  ),
})

/**
 * A thread, asked of Slack whole; what it says of who waits for me is heard by the feed. The `ts` of
 * a reply gives the thread it is in.
 */
export type ReadThread = (
  slack: SlackConnection,
  id: string,
) => Effect.Effect<ThreadRead, RemoteError>

export const makeReadThread = (feed: SlackFeed, history: SlackHistory): ReadThread => {
  const read: ReadThread = (slack, id) =>
    Effect.gen(function* () {
      const [channel, ts] = [channelOfThreadId(id), tsOfThreadId(id)]
      const said = yield* history.thread(slack, channel, ts)
      const thread = said.messages[0]?.thread ?? null
      if (thread !== null && thread !== ts) return yield* read(slack, threadIdOf(channel, thread))
      const messages = yield* feed.threadRead(id, said.messages)
      return { id, messages, at: yield* Clock.currentTimeMillis }
    })
  return read
}

/** The threads I opened by their link. */
export interface OpenedThreads {
  readonly now: Effect.Effect<ReadonlyMap<string, OpenedThread>>
  /** At once, then on every change. */
  readonly changes: Stream.Stream<ReadonlyMap<string, OpenedThread>>
  /** Opens a thread of `space`, just read; one opened already is opened again. */
  readonly open: (space: string, read: ThreadRead) => Effect.Effect<void>
}

/**
 * The threads I opened, and the source `opened` that reads each again. Which they are is a file of
 * the plugin's data; their words are in memory only, and read again after a restart. One leaves 14
 * days after I opened it if nothing moved since, when Slack no longer shows it to me, or when I am in
 * another workspace.
 */
export const makeOpened = (parts: {
  readonly connection: Connection<SlackConnection>
  readonly feed: SlackFeed
  readonly read: ReadThread
}): Effect.Effect<OpenedThreads, FileTooNew, Store | PluginFiles | Scope.Scope> =>
  Effect.gen(function* () {
    const { connection, feed, read } = parts
    const store = yield* Store
    const scope = yield* Effect.scope
    const file = yield* (yield* PluginFiles).file(OPENED_FILE, {
      schema: OpenedFile,
      version: 1,
      empty: { version: 1, threads: [] },
      mode: 0o600,
    })
    const state = yield* SubscriptionRef.make<ReadonlyMap<string, OpenedThread>>(
      new Map(
        (yield* file.read).threads.map(({ id, space, at }) => [id, { space, at, read: null }]),
      ),
    )
    const changing = yield* Semaphore.make(1)

    /** Changes which are opened, in memory and in the file; those that left it. */
    const change = (
      f: (held: ReadonlyMap<string, OpenedThread>) => Iterable<[string, OpenedThread]>,
    ) =>
      changing.withPermits(1)(
        Effect.gen(function* () {
          const before = yield* SubscriptionRef.get(state)
          const after = new Map(f(before))
          yield* SubscriptionRef.set(state, after)
          yield* file.write({
            version: 1,
            threads: Array.from(after, ([id, { space, at }]) => ({ id, space, at })),
          })
          return [...before.keys()].filter((id) => !after.has(id))
        }),
      )

    const NOTHING: Batch = { full: true, rows: {} }

    /** It leaves the list; its instance closes once the read that found so ended. */
    const forget = (id: string) =>
      Effect.gen(function* () {
        yield* change((held) => [...held].filter(([one]) => one !== id))
        yield* Effect.forkIn(source.close(id), scope)
        return NOTHING
      })

    const source: DataSourceHandle<object> = yield* store.source<object>("opened", {
      read: (_, { key }) =>
        Effect.gen(function* () {
          const held = (yield* SubscriptionRef.get(state)).get(key)
          const now = yield* Clock.currentTimeMillis
          if (held === undefined || now - (held.read?.at ?? 0) < JUST_READ_MS) return NOTHING
          const slack = yield* connection.current.pipe(
            Effect.mapError(({ message }) => new SourceFailed({ message, transport: false })),
          )
          const { place } = yield* feed.now
          if (place === null) {
            return yield* new SourceFailed({
              message: M.text("thread.notReadYet"),
              transport: false,
            })
          }
          if (!place.channels.has(channelOfThreadId(key))) return yield* forget(key)
          const answer = yield* read(slack, key).pipe(
            Effect.provideService(InBackground, true),
            Effect.result,
          )
          if (answer._tag === "Failure") {
            return answer.failure.reason === "missing"
              ? yield* forget(key)
              : yield* connection.sourceFailedOf(answer.failure)
          }
          const { messages } = answer.success
          const moved = Math.max(held.at, msOfTs(messages.at(-1)?.ts ?? "0"))
          if (messages.length === 0 || now - moved >= KEPT_MS) return yield* forget(key)
          yield* SubscriptionRef.update(state, (all) => {
            const one = all.get(key)
            return one === undefined ? all : new Map(all).set(key, { ...one, read: answer.success })
          })
          return NOTHING
        }),
    })

    const openAll = Effect.gen(function* () {
      for (const id of (yield* SubscriptionRef.get(state)).keys()) {
        yield* source.open(id, {}, { everyMs: EVERY_MS })
      }
    })

    // Where I am decides which can be read: none while nobody knows, nor those of elsewhere.
    yield* feed.states.pipe(
      Stream.map(({ place }) => place?.space.id ?? null),
      Stream.changes,
      Stream.runForEach((space) =>
        Effect.gen(function* () {
          if (space === null) {
            const held = yield* SubscriptionRef.get(state)
            return yield* Effect.forEach(held.keys(), source.close, { discard: true })
          }
          const left = yield* change((held) => [...held].filter(([, one]) => one.space === space))
          yield* Effect.forEach(left, source.close, { discard: true })
          yield* openAll
        }),
      ),
      Effect.forkScoped,
    )

    return {
      now: SubscriptionRef.get(state),
      changes: SubscriptionRef.changes(state),
      open: (space, read) =>
        Effect.gen(function* () {
          const { id } = read
          const at = yield* Clock.currentTimeMillis
          const left = yield* change((held) =>
            [
              ...[...held].filter(([one]) => one !== id),
              [id, { space, at, read }] as [string, OpenedThread],
            ].slice(-OPENED_MAX),
          )
          yield* Effect.forEach(left, source.close, { discard: true })
          yield* source.open(id, {}, { everyMs: EVERY_MS })
        }),
    }
  })
