import {
  type Connection,
  type DataSourceReader,
  Journal,
  RemoteError,
  type Row,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import type { SlackConnection, SlackWeb } from "../src/server/adapters/web.ts"
import { makeFeed } from "../src/server/application/feed.ts"
import type { SlackHistory } from "../src/server/application/history.ts"
import { makeLive } from "../src/server/application/live.ts"
import { makeTold } from "../src/server/application/told.ts"
import type { Watches } from "../src/server/application/Watches.ts"
import { type LiveParams, tsOfMs } from "../src/shared/index.ts"
import { watchOf } from "./home.ts"

/**
 * How the channels I follow are read again beside the reads of the source `live`: over a store of
 * this test's, which reads when it is told to, and a history the test answers.
 */

const CHANNEL = "C0INCIDENTS"
const OTHER = "C0BACKEND"
const NOW = Date.now()
const OLD = tsOfMs(NOW - 3 * 24 * 60 * 60_000)

type Asked = Parameters<SlackHistory["since"]>[1]

const setup = (since: (asked: Asked) => ReturnType<SlackHistory["since"]>) =>
  Effect.gen(function* () {
    const held = new Map<string, ReadonlyMap<string, Row>>()
    const told: Array<string> = []
    let reader: DataSourceReader<LiveParams> | null = null
    const rows = (kind: string) => [...(held.get(kind)?.values() ?? [])]

    /** One whole read, its batch written and told as the core does. */
    const read = (asked = false) =>
      Effect.gen(function* () {
        if (reader === null) return yield* Effect.die("no reader")
        const params = { url: "" }
        const first = held.size === 0
        const known = (kind: string) => Effect.sync(() => rows(kind))
        const batch = yield* reader.read(params, { key: "all", first, asked, known })
        for (const [kind, given] of Object.entries(batch.rows)) {
          const next = new Map(batch.full ? [] : held.get(kind))
          for (const row of given) {
            if ("data" in row) next.set(String(row.id), { ...row, fetchedAt: 0 })
          }
          held.set(kind, next)
        }
        const applied = { source: "live", key: "all", params, first, full: batch.full, kinds: {} }
        yield* reader.applied?.({ ...applied, mine: () => false }) ?? Effect.void
      })

    const store = {
      rows: ({ kind }: { kind: string }) => Effect.sync(() => rows(kind)),
      get: () => Effect.succeed(Option.none()),
      source: (_: string, given: DataSourceReader<LiveParams>) =>
        Effect.sync(() => {
          reader = given
          return {
            open: () => Effect.void,
            close: () => Effect.void,
            refresh: () => Effect.ignore(read(true)),
          }
        }),
    } as unknown as Store["Service"]
    const journal = {
      append: (_: unknown, { key }: { key: string }) =>
        Effect.sync(() => {
          told.push(key)
          return true
        }),
      of: () => Effect.succeed([]),
    } as unknown as Journal["Service"]

    const slack = { url: "", token: {} } as unknown as SlackConnection
    const connection = {
      current: Effect.succeed(slack),
      optional: Effect.succeed(slack),
      changes: Stream.never,
      sourceFailedOf: ({ reason }: RemoteError) =>
        new SourceFailed({ message: { literal: reason }, transport: false }),
    } as unknown as Connection<SlackConnection>
    /** What the next reads of the Web API fail with. */
    let failing: RemoteError | null = null
    const answer = <A>(value: A) =>
      Effect.suspend(() => (failing === null ? Effect.succeed(value) : Effect.fail(failing)))
    const web = {
      identity: () =>
        answer({
          space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
          me: { id: "U0ADA", name: "ada" },
          scopes: [],
        }),
      pages: () =>
        answer({
          pages: [
            {
              channels: [
                { id: CHANNEL, name: "incidents" },
                { id: OTHER, name: "backend" },
              ],
            },
          ],
          truncated: false,
        }),
      read: () => Effect.fail(new RemoteError({ reason: "missing", status: 200, code: null })),
    } as unknown as SlackWeb

    const following = new Map([CHANNEL, OTHER].map((id) => [id, watchOf(id)]))
    const watches = {
      now: () => ({ watches: following }),
      changes: Stream.never,
    } as unknown as Watches
    const asked: Array<Asked> = []
    const history = {
      since: (_: SlackConnection, one: Asked) =>
        Effect.suspend(() => {
          asked.push(one)
          return since(one)
        }),
    } as unknown as SlackHistory

    const parts = { web, connection, history, watches }
    const feed = yield* makeFeed({
      web,
      connection,
      followed: () => new Set(following.keys()),
    }).pipe(Effect.provideService(Store, store))
    const live = yield* makeLive({
      ...parts,
      feed,
      told: makeTold(journal),
      notices: { asked: () => Effect.void },
    }).pipe(Effect.provideService(Store, store), Effect.provideService(Journal, journal))
    let written = 0
    /** Someone writes in a channel, heard live; gives what names the message. */
    const hears = (more: Record<string, unknown> = {}) =>
      Effect.gen(function* () {
        const ts = tsOfMs(NOW + ++written)
        yield* feed.heard({
          type: "message",
          channel: CHANNEL,
          user: "U0LEO",
          text: "Up.",
          ts,
          ...more,
        })
        return `${CHANNEL}:${ts}`
      })
    const caughtUpAt = (id: string) => held.get("channel")?.get(id)?.data.caughtUpAt
    return {
      live,
      read,
      hears,
      told,
      asked,
      caughtUpAt,
      failWith: (error: RemoteError | null) => {
        failing = error
      },
      /** Once what waits its turn has had it. */
      settled: Effect.sleep("20 millis"),
    }
  })

const NOTHING = { messages: [], leftOut: 0, more: false }
const failed = (reason: RemoteError["reason"], more: { readonly retryAfterMs?: number } = {}) =>
  new RemoteError({ reason, status: 200, code: null, ...more })

describe("the channels I follow, read again", () => {
  it.live("hold back nothing of what is heard meanwhile", () =>
    Effect.gen(function* () {
      const { live, read, hears, told, asked, settled } = yield* setup(() => Effect.never)
      yield* live.opened(true)
      yield* read()
      yield* read(true)
      yield* settled
      assert.lengthOf(asked, 1)
      const key = yield* hears()
      yield* read()
      assert.deepStrictEqual(told, [key])
    }).pipe(Effect.scoped),
  )

  it.live("are each read from where they were, one that fails too", () =>
    Effect.gen(function* () {
      const said = {
        _tag: "Written",
        channel: OTHER,
        ts: tsOfMs(NOW),
        thread: null,
        parent: null,
        from: "U0ANA",
        as: null,
        app: false,
        direct: false,
        text: "Missed.",
        files: [],
      } as const
      const { live, read, told, asked, caughtUpAt, settled } = yield* setup(({ channel }) =>
        channel === CHANNEL
          ? Effect.fail(failed("failed"))
          : Effect.succeed({ ...NOTHING, messages: [said] }),
      )
      yield* live.opened(true)
      yield* read()
      const from = caughtUpAt(CHANNEL)
      assert.isNumber(from)
      yield* settled
      yield* read(true)
      yield* settled
      // The other one is told by a read of its own, and that read catches up nothing.
      assert.deepStrictEqual(told, [`${OTHER}:${said.ts}`])
      assert.deepStrictEqual(
        asked.map((one) => one.channel),
        [CHANNEL, OTHER],
      )
      assert.strictEqual(caughtUpAt(CHANNEL), from)
      assert.isAbove(Number(caughtUpAt(OTHER)), Number(from))
      yield* read(true)
      yield* settled
      assert.strictEqual(asked[2]?.since, asked[0]?.since)
    }).pipe(Effect.scoped),
  )

  it.live(
    "have their older threads asked for when something may have been missed, and only then",
    () =>
      Effect.gen(function* () {
        const { live, read, hears, asked, settled } = yield* setup(() => Effect.succeed(NOTHING))
        const olderOf = Effect.gen(function* () {
          yield* read(true)
          yield* settled
          return asked.splice(0).find((one) => one.channel === CHANNEL)?.olderThreads
        })
        yield* live.opened(true)
        yield* read()
        yield* hears({ thread_ts: OLD })
        yield* hears()
        assert.deepStrictEqual(yield* olderOf, [OLD])
        assert.deepStrictEqual(yield* olderOf, [], "the connection stayed open, and alone")
        yield* live.closed
        assert.deepStrictEqual(yield* olderOf, [OLD])
        yield* live.opened(false)
        assert.deepStrictEqual([yield* olderOf, yield* olderOf], [[OLD], [OLD]], "shared")
      }).pipe(Effect.scoped),
  )
})

describe("a read Slack does not answer", () => {
  it.live("still writes what the live connection says, unless something is in the way", () =>
    Effect.gen(function* () {
      const { live, read, hears, told, failWith } = yield* setup(() => Effect.succeed(NOTHING))
      yield* read()
      failWith(failed("unreachable"))
      // Without a live connection, it fails.
      yield* Effect.flip(read(true))
      yield* live.opened(true)
      const key = yield* hears()
      yield* read()
      assert.deepStrictEqual(told, [key])
      for (const error of [failed("refused"), failed("limited", { retryAfterMs: 1_000 })]) {
        failWith(error)
        yield* Effect.flip(read(true))
      }
    }).pipe(Effect.scoped),
  )
})
