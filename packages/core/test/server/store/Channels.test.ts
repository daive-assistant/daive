import { type ChannelStatus, isTextKey, literal } from "@daive/sdk/contracts"
import { defineStore } from "@daive/sdk/plugin"
import {
  type Batch,
  ChannelFailed,
  type ChannelReader,
  type ChannelSignal,
  SourceFailed,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import {
  type Cause,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Logger,
  Option,
  Queue,
  Scope,
  Stream,
} from "effect"
import { TestClock } from "effect/testing"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { Channels, DataSources, NodeSqlite, Stores } from "../../../src/server/store/index.ts"

/** The channels of a store, on a test clock: when they open again, and what their sources read. */

const SECOND = 1_000
const MINUTE = 60 * SECOND

const FORGE = defineStore({
  kinds: { note: { id: "string", fields: {} } },
  sources: {
    mine: { label: literal("Mine"), kinds: ["note"] },
    other: { label: literal("Other"), kinds: ["note"] },
  },
  channels: { socket: { label: literal("Connection"), sources: ["mine"] } },
})

const run = <A, E>(body: Effect.Effect<A, E, Channels | DataSources | Stores | Scope.Scope>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-channels-" })
    return yield* Effect.gen(function* () {
      yield* (yield* Stores).declare("forge", FORGE)
      // A page is shown, and says so again every minute: a source is read as often.
      yield* (yield* DataSources)
        .setPresence("page", "visible")
        .pipe(Effect.andThen(Effect.sleep(MINUTE)), Effect.forever, Effect.forkScoped)
      return yield* body
    }).pipe(
      Effect.provide(
        Channels.layer.pipe(
          Layer.provideMerge(DataSources.layer),
          Layer.provideMerge(Stores.layer),
          Layer.provideMerge(NodeSqlite),
          Layer.provideMerge(Redactor.layer),
          Layer.provideMerge(Home.layerAt(directory)),
        ),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Lets what is ready run, the clock standing still. */
const settle = TestClock.adjust(0)

type Said = Queue.Queue<ChannelSignal, ChannelFailed | Cause.Done>

/** A service whose connections the test speaks on: each one opened, the last one last. */
const serviceOf = (options: { readonly quietMs?: number } = {}) => {
  const connections: Array<Said> = []
  let closed = 0
  const reader: ChannelReader = {
    ...options,
    connect: Stream.unwrap(
      Effect.gen(function* () {
        const said: Said = yield* Queue.unbounded<ChannelSignal, ChannelFailed | Cause.Done>()
        connections.push(said)
        yield* Effect.addFinalizer(() => Effect.sync(() => closed++))
        return Stream.fromQueue(said)
      }),
    ),
  }
  const last = () => connections[connections.length - 1] as Said
  return {
    reader,
    opened: () => connections.length,
    closed: () => closed,
    say: (signal: ChannelSignal) => Effect.andThen(Queue.offer(last(), signal), settle),
    end: Effect.suspend(() => Effect.andThen(Queue.end(last()), settle)),
    interrupt: Effect.suspend(() => Effect.andThen(Queue.interrupt(last()), settle)),
    shutdown: Effect.suspend(() => Effect.andThen(Queue.shutdown(last()), settle)),
    fail: (reason: ChannelFailed["reason"], retryAfterMs?: number) =>
      Effect.andThen(
        Queue.fail(
          last(),
          new ChannelFailed({
            message: literal(reason),
            reason,
            ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
          }),
        ),
        settle,
      ),
  }
}

const OPENED: ChannelSignal = { _tag: "Opened", alone: true }

const statusOf = Effect.gen(function* () {
  const [status] = Option.getOrThrow(yield* Stream.runHead((yield* Channels).statuses))
  return status as ChannelStatus
})

const sourceOf = (id: string) =>
  Effect.gen(function* () {
    const all = Option.getOrThrow(yield* Stream.runHead((yield* DataSources).statuses))
    const found = all.find((status) => status.id === id)
    if (found === undefined) return yield* Effect.die(new Error(`no instance ${id}`))
    return found
  })

/** The instance `me` of `name`, read once, and how many times it was read. */
const sourceRead = (name = "mine") =>
  Effect.gen(function* () {
    const store = yield* (yield* DataSources).facetOf("forge")
    const state = { reads: 0, fails: false }
    const handle = yield* store.source<null>(name, {
      read: () =>
        Effect.suspend(() => {
          state.reads++
          return state.fails
            ? Effect.fail(new SourceFailed({ message: literal("No answer"), transport: true }))
            : Effect.succeed<Batch>({ full: false, rows: { note: [{ id: "a", data: {} }] } })
        }),
    })
    yield* handle.open("me", null)
    yield* settle
    return state
  })

const opening = (reader: ChannelReader, changes: Stream.Stream<unknown> = Stream.never) =>
  Effect.gen(function* () {
    yield* (yield* Channels).channel("forge", "socket", reader, changes)
    yield* settle
  })

describe("Channels, what an open one covers", () => {
  it.effect("is read in whole when it opens, then every 10 minutes, and where it rings", () =>
    run(
      Effect.gen(function* () {
        const mine = yield* sourceRead()
        const other = yield* sourceRead("other")
        const service = serviceOf()
        yield* opening(service.reader)
        assert.strictEqual((yield* statusOf).state, "connecting")
        assert.strictEqual(mine.reads, 1)

        yield* service.say(OPENED)
        const status = yield* statusOf
        assert.deepStrictEqual([status.id, status.state], ["forge.socket", "open"])
        // A partial read of the whole instance counts as any other.
        assert.strictEqual(mine.reads, 2)
        assert.isTrue((yield* sourceOf("forge.mine:me")).live)
        assert.isFalse((yield* sourceOf("forge.other:me")).live)

        yield* TestClock.adjust(10 * MINUTE - 1)
        assert.strictEqual(mine.reads, 2)
        assert.isAtLeast(other.reads, 10)
        yield* TestClock.adjust(1)
        assert.strictEqual(mine.reads, 3)

        // A signal is read soon; one of a source it does not speak for, never by its word.
        yield* TestClock.adjust(20 * SECOND)
        yield* service.say({ _tag: "Ring", source: "mine" })
        yield* TestClock.adjust(SECOND)
        assert.strictEqual(mine.reads, 4)
        assert.isNotNull((yield* statusOf).lastSignalAt)
        const before = other.reads
        yield* service.say({ _tag: "Ring", source: "other" })
        yield* TestClock.adjust(SECOND)
        assert.strictEqual(other.reads, before)
      }),
    ),
  )

  it.effect("is asked for as before once it falls: at once, when it is late by then", () =>
    run(
      Effect.gen(function* () {
        const mine = yield* sourceRead()
        const service = serviceOf()
        yield* opening(service.reader)
        yield* service.say(OPENED)
        yield* TestClock.adjust(5 * MINUTE)
        assert.strictEqual(mine.reads, 2)

        yield* service.fail("lost")
        assert.strictEqual((yield* statusOf).state, "lost")
        assert.strictEqual(mine.reads, 3)
        const source = yield* sourceOf("forge.mine:me")
        assert.isFalse(source.live)
        assert.strictEqual((source.nextAt ?? 0) - (source.readAt ?? 0), MINUTE)
      }),
    ),
  )

  it.effect("is asked for as often while another connection shares the signals", () =>
    run(
      Effect.gen(function* () {
        const mine = yield* sourceRead()
        const service = serviceOf()
        yield* opening(service.reader)
        yield* service.say({ _tag: "Opened", alone: false })
        assert.strictEqual((yield* statusOf).state, "shared")
        assert.strictEqual(mine.reads, 2)
        assert.isFalse((yield* sourceOf("forge.mine:me")).live)
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(mine.reads, 3)
        // Alone again: what it did not hear is read once more, then less often.
        yield* service.say(OPENED)
        assert.strictEqual(mine.reads, 4)
        yield* TestClock.adjust(5 * MINUTE)
        assert.strictEqual(mine.reads, 4)
      }),
    ),
  )

  it.effect("is read again when it opens though it fails, and keeps its own spacing", () =>
    run(
      Effect.gen(function* () {
        const mine = yield* sourceRead()
        const service = serviceOf()
        yield* opening(service.reader)
        mine.fails = true
        yield* service.say(OPENED)
        const failing = yield* sourceOf("forge.mine:me")
        assert.deepStrictEqual([failing.state, failing.live], ["failing", false])
        assert.isBelow((failing.nextAt ?? 0) - (yield* TestClock.testClockWith(nowOf)), 5 * MINUTE)

        yield* service.fail("lost")
        mine.fails = false
        yield* TestClock.adjust(SECOND)
        yield* service.say(OPENED)
        assert.isTrue((yield* sourceOf("forge.mine:me")).live)
      }),
    ),
  )
})

const nowOf = (clock: TestClock.TestClock) => clock.currentTimeMillis

describe("Channels, opened again", () => {
  it.effect("later each time it is lost, at once when asked to come back", () =>
    run(
      Effect.gen(function* () {
        const service = serviceOf()
        yield* opening(service.reader)
        yield* service.fail("lost")
        const { since, nextAt } = yield* statusOf
        assert.isNotNull(nextAt)
        yield* TestClock.adjust(SECOND)
        assert.strictEqual(service.opened(), 2)
        yield* service.fail("lost")
        const again = yield* statusOf
        // Lost since it fell first.
        assert.deepStrictEqual([again.state, again.since], ["lost", since])
        yield* TestClock.adjust(SECOND)
        assert.strictEqual(service.opened(), 2)
        yield* TestClock.adjust(SECOND)
        assert.strictEqual(service.opened(), 3)

        yield* service.say(OPENED)
        yield* TestClock.adjust(MINUTE)
        yield* service.end
        assert.strictEqual(service.opened(), 4)
        assert.strictEqual((yield* statusOf).state, "connecting")
        assert.strictEqual(service.closed(), 3)
      }),
    ),
  )

  it.effect("when it takes 30 s to open, or says nothing for longer than it promised", () =>
    run(
      Effect.gen(function* () {
        const service = serviceOf({ quietMs: 10 * SECOND })
        yield* opening(service.reader)
        yield* TestClock.adjust(30 * SECOND)
        const lost = yield* statusOf
        assert.strictEqual(lost.state, "lost")
        assert.deepStrictEqual(lost.message, { key: "core.store.channelLost.noAnswer" })

        yield* TestClock.adjust(SECOND)
        yield* service.say(OPENED)
        yield* TestClock.adjust(9 * SECOND)
        yield* service.say({ _tag: "Alive" })
        yield* TestClock.adjust(9 * SECOND)
        const open = yield* statusOf
        assert.deepStrictEqual([open.state, open.lastSignalAt], ["open", null])
        yield* TestClock.adjust(SECOND)
        const quiet = yield* statusOf
        assert.strictEqual(quiet.state, "lost")
        assert.deepStrictEqual(quiet.message, { key: "core.store.channelLost.quiet" })
      }),
    ),
  )

  it.effect("only once I ask or something changed, when it was refused", () =>
    run(
      Effect.gen(function* () {
        const channels = yield* Channels
        const changes = yield* Queue.unbounded<void>()
        const service = serviceOf()
        yield* opening(service.reader, Stream.fromQueue(changes))
        for (const reason of ["refused", "notSetUp"] as const) {
          yield* service.fail(reason)
          const held = yield* statusOf
          assert.deepStrictEqual([held.state, held.nextAt], [reason, null])
          const tries = service.opened()
          yield* TestClock.adjust(60 * MINUTE)
          yield* channels.slept
          yield* settle
          assert.strictEqual(service.opened(), tries)
          yield* reason === "refused"
            ? channels.reconnect("forge.socket")
            : Queue.offer(changes, undefined)
          yield* settle
          assert.strictEqual(service.opened(), tries + 1)
        }
        const unknown = yield* Effect.flip(channels.reconnect("forge.other"))
        assert.isTrue(
          isTextKey(unknown.message) && unknown.message.key === "core.store.unknownChannel",
        )
      }),
    ),
  )

  it.effect("no sooner than its service asked, and once the machine woke", () =>
    run(
      Effect.gen(function* () {
        const channels = yield* Channels
        const service = serviceOf()
        yield* opening(service.reader)
        yield* service.fail("limited", 5 * MINUTE)
        assert.strictEqual((yield* statusOf).state, "limited")
        yield* channels.slept
        yield* TestClock.adjust(5 * MINUTE - 1)
        assert.strictEqual(service.opened(), 1)
        yield* TestClock.adjust(1)
        assert.strictEqual(service.opened(), 2)

        yield* service.say(OPENED)
        yield* channels.slept
        yield* settle
        assert.strictEqual(service.opened(), 3)
        assert.strictEqual(service.closed(), 2)
      }),
    ),
  )

  it.effect("after its own stream interrupts itself, as a queue shut down with its socket", () =>
    run(
      Effect.gen(function* () {
        const channels = yield* Channels
        const service = serviceOf()
        yield* opening(service.reader)
        for (const cut of [service.interrupt, service.shutdown]) {
          const tries = service.opened()
          yield* service.say(OPENED)
          yield* TestClock.adjust(2 * MINUTE)
          yield* cut
          const status = yield* statusOf
          assert.strictEqual(status.state, "lost")
          assert.deepStrictEqual(status.message, { key: "core.platform.unexpected" })
          yield* TestClock.adjust(SECOND)
          assert.strictEqual(service.opened(), tries + 1)
          yield* service.say(OPENED)
          assert.strictEqual((yield* statusOf).state, "open")
          yield* channels.reconnect("forge.socket")
          yield* settle
          assert.strictEqual(service.opened(), tries + 2)
        }
      }),
    ),
  )

  it.effect("after a bug of its plugin, whose log never holds the address it died on", () => {
    const logged: Array<string> = []
    const logs = Logger.layer([
      Logger.map(Logger.formatStructured, (entry) => {
        logged.push(JSON.stringify(entry))
      }),
    ])
    return run(
      Effect.gen(function* () {
        yield* opening({
          connect: Stream.fromEffect(
            Effect.sync((): ChannelSignal => {
              throw new Error("wss://service.example/?ticket=s3cret did not open")
            }),
          ),
        })
        const status = yield* statusOf
        assert.strictEqual(status.state, "lost")
        assert.deepStrictEqual(status.message, { key: "core.platform.unexpected" })
        const told = logged.find((line) => line.includes("A channel died"))
        assert.include(told, "Channels.test.ts")
        assert.isFalse(logged.some((line) => line.includes("s3cret")))
      }),
    ).pipe(Effect.provide(logs))
  })

  it.effect("no more once its plugin is unloaded, its connection closed", () =>
    run(
      Effect.gen(function* () {
        const mine = yield* sourceRead()
        const service = serviceOf()
        const plugin = yield* Scope.fork(yield* Effect.scope)
        yield* opening(service.reader).pipe(Scope.provide(plugin))
        yield* service.say(OPENED)
        yield* Scope.close(plugin, Exit.void)
        yield* settle
        assert.strictEqual(service.closed(), 1)
        assert.deepStrictEqual(yield* Stream.runHead((yield* Channels).statuses), Option.some([]))
        assert.isFalse((yield* sourceOf("forge.mine:me")).live)
        assert.strictEqual(mine.reads, 2)
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(service.opened(), 1)
        assert.strictEqual(mine.reads, 3)
      }),
    ),
  )
})
