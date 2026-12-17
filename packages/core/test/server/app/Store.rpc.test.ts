import { createServer, type IncomingHttpHeaders } from "node:http"
import { join } from "node:path"
import { type DataSourceStatus, dataSourceId } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { STORE_FILE, STORE_FOLDER } from "../../../src/server/store/index.ts"
import { coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { TallyRpcs } from "../../fixtures/plugins/tally/src/shared/rpcs.ts"
import { FIXTURE_PLUGINS, first, keyOf, TALLY } from "../../helpers.ts"

/** The one instance of Tally's data source, as the core names it. */
const TICKS = dataSourceId("tally", "ticks", "all")

/** Tally, and three plugins whose declarations cannot be put in place. */
const App = TestApp({
  plugins: [
    TALLY,
    ...["bad-store", "stray-event", "malformed"].map((id) => join(FIXTURE_PLUGINS, id)),
  ],
})

/** The status of Tally's instance once `when` holds of it. */
const ticksWhen = (when: (status: DataSourceStatus) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchDataSources(), (all: ReadonlyArray<DataSourceStatus>) =>
      all.some((one) => one.id === TICKS && when(one)),
    )
    const found = all.find((one) => one.id === TICKS)
    if (found === undefined) return yield* Effect.die("Tally's data source is not listed.")
    return found
  })

const read = (status: DataSourceStatus) => status.state === "ok" && status.readAt !== null

/** A server of this test, and the headers of each request it was sent. */
interface Listener {
  readonly url: string
  readonly asked: Array<IncomingHttpHeaders>
  readonly close: Effect.Effect<void>
}

/** A server of this test on a port of its own, on this machine alone, closed with the test. */
const listener = Effect.acquireRelease(
  Effect.callback<Listener>((resume) => {
    const asked: Array<IncomingHttpHeaders> = []
    const server = createServer((request, response) => {
      asked.push(request.headers)
      response.writeHead(204).end()
    })
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address !== null ? address.port : 0
      resume(
        Effect.succeed({
          url: `http://127.0.0.1:${port}/ping`,
          asked,
          close: Effect.callback<void>((closed) => {
            server.close(() => closed(Effect.void))
            server.closeAllConnections()
          }),
        }),
      )
    })
  }),
  ({ close }) => close,
)

layer(App, { excludeTestServices: true })("the store over WebSocket", (it) => {
  describe("a data source a plugin opened", () => {
    it.effect("is listed with its plugin's label, read at once, and says what it holds", () =>
      Effect.gen(function* () {
        const status = yield* ticksWhen(read)
        assert.deepStrictEqual(
          { owner: status.owner, source: status.source, key: status.key, rows: status.rows },
          { owner: "tally", source: "ticks", key: "all", rows: 0 },
        )
        assert.strictEqual(keyOf(status.label), "tally.sourceLabel")
        assert.isNull(status.failingSince)
        assert.isNull(status.message)
        assert.isNotNull(status.nextAt)
      }),
    )

    it.effect("is read now when asked, by its id or with every other", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient("tally", TallyRpcs)
        yield* ticksWhen(read)
        yield* tally.Bump()
        yield* tally.Bump()
        // Nothing read it yet: the store holds what the last read gave.
        assert.deepStrictEqual(yield* tally.Ticks({}), [])
        yield* client.RefreshDataSource({ id: TICKS })
        assert.deepStrictEqual(yield* tally.Ticks({}), [
          { id: 1, parity: "odd" },
          { id: 2, parity: "even" },
        ])
        assert.deepStrictEqual(yield* tally.Ticks({ parity: "even" }), [{ id: 2, parity: "even" }])
        assert.strictEqual((yield* ticksWhen(read)).rows, 2)

        yield* tally.Bump()
        yield* client.RefreshDataSource({})
        assert.strictEqual((yield* tally.Ticks({})).length, 3)

        const unknown = yield* Effect.flip(client.RefreshDataSource({ id: "tally.ticks:nobody" }))
        assert.strictEqual(keyOf(unknown), "core.store.unknownSource")
      }),
    )

    it.effect("says it fails in its plugin's words, keeps what it held, then reads again", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient("tally", TallyRpcs)
        const before = yield* tally.Ticks({})
        yield* tally.Break({ broken: true })
        yield* client.RefreshDataSource({ id: TICKS })
        const failing = yield* ticksWhen((status) => status.state === "failing")
        assert.strictEqual(keyOf(failing.message), "tally.readFailed")
        assert.isNotNull(failing.failingSince)
        assert.deepStrictEqual(yield* tally.Ticks({}), before)

        yield* tally.Break({ broken: false })
        yield* client.RefreshDataSource({ id: TICKS })
        const back = yield* ticksWhen(read)
        assert.isNull(back.failingSince)
        assert.isNull(back.message)
      }),
    )

    it.effect("reads sooner while a page of Daive is shown than when none is open", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const waitOf = (status: DataSourceStatus) => (status.nextAt ?? 0) - (status.readAt ?? 0)
        yield* client.SetPresence({ page: "page-1", presence: "visible" })
        yield* client.RefreshDataSource({ id: TICKS })
        const shown = waitOf(yield* ticksWhen(read))
        yield* client.SetPresence({ page: "page-1", presence: "away" })
        yield* client.RefreshDataSource({ id: TICKS })
        const away = waitOf(yield* ticksWhen(read))
        assert.isAbove(shown, 0)
        assert.isAbove(away, shown)
      }),
    )
  })

  describe("what the stores hold", () => {
    it.effect("is told by plugin and by kind, and kept in one file of the home", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient("tally", TallyRpcs)
        yield* client.RefreshDataSource({ id: TICKS })
        const held = (yield* tally.Ticks({})).length
        const info = yield* client.ListStoreInfo()
        // A plugin whose store could not be declared keeps none.
        assert.deepStrictEqual(
          info.map((one) => ({ owner: one.owner, kinds: one.kinds })),
          [{ owner: "tally", kinds: [{ kind: "tick", rows: held }] }],
        )
        assert.isAtLeast(info[0]?.bytes ?? -1, 0)
        const fs = yield* FileSystem.FileSystem
        const home = yield* Home
        assert.isTrue(yield* fs.exists(join(home.directory, STORE_FOLDER, STORE_FILE)))
      }).pipe(Effect.provide(NodeServices.layer)),
    )

    it.effect("is emptied and read again when asked, which tells nobody", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient("tally", TallyRpcs)
        yield* tally.Bump()
        yield* client.RefreshDataSource({ id: TICKS })
        const ticks = yield* tally.Ticks({})
        const told = (yield* first(client.WatchNotifications())).length
        const recorded = (yield* first(client.WatchEvents({ filter: { owner: "tally" } }))).total
        assert.isAbove(told, 0)
        assert.isAbove(recorded, 0)
        const before = yield* ticksWhen(read)

        yield* client.RebuildStore({ owner: "tally" })
        // Read again from nothing: the same rows, by a read later than the one before.
        const after = yield* ticksWhen(
          (status) =>
            read(status) && status.rows === ticks.length && status.readAt !== before.readAt,
        )
        assert.isAbove(after.readAt ?? 0, before.readAt ?? 0)
        assert.deepStrictEqual(yield* tally.Ticks({}), ticks)
        // What came back is where things stand, not news.
        assert.strictEqual((yield* first(client.WatchNotifications())).length, told)
        assert.strictEqual(
          (yield* first(client.WatchEvents({ filter: { owner: "tally" } }))).total,
          recorded,
        )

        const none = yield* Effect.flip(client.RebuildStore({ owner: "nobody" }))
        assert.strictEqual(keyOf(none), "core.store.unknownStore")
      }),
    )
  })

  describe("a plugin whose declarations cannot be put in place", () => {
    it.effect("is not loaded, and says why", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins())
        const of = (id: string) => plugins.find((one) => one.manifest.id === id)
        const said = (id: string) => {
          const error = of(id)?.error
          return error !== null && error !== undefined && "literal" in error ? error.literal : ""
        }
        assert.strictEqual(of("tally")?.state, "active")
        // A store that is not one: refused with the store's own sentence.
        assert.strictEqual(of("bad-store")?.state, "failed")
        assert.deepStrictEqual(of("bad-store")?.error, {
          key: "core.store.declaration.name",
          params: { name: "Bad Kind" },
        })
        // An event about a kind its store does not declare: a bug of the plugin, said as data.
        assert.strictEqual(of("stray-event")?.state, "failed")
        assert.include(said("stray-event"), 'is about "thing", which is not a kind of its store')
        // A declaration that is not shaped as one, named from the plugin's own folder.
        assert.strictEqual(of("malformed")?.state, "failed")
        assert.include(said("malformed"), "src/server/index.ts declares something wrong")
      }),
    )

    it.effect("leaves nothing declared behind", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const notices = yield* first(client.WatchNoticeKinds())
        assert.deepStrictEqual([...new Set(notices.map((kind) => kind.source))].sort(), [
          "core",
          "tally",
        ])
        const events = yield* first(client.WatchEventKinds())
        assert.deepStrictEqual([...new Set(events.map((kind) => kind.owner))].sort(), [
          "core",
          "tally",
        ])
      }),
    )
  })

  describe("a plugin's requests to its remote service", () => {
    it.effect("leave with the client the core gave it, and no trace header", () =>
      Effect.gen(function* () {
        const { url, asked } = yield* listener
        const tally = yield* pluginClient("tally", TallyRpcs)
        assert.strictEqual(yield* tally.Fetch({ url }), 204)
        assert.strictEqual(asked.length, 1)
        assert.isUndefined(asked[0]?.traceparent)
        assert.isUndefined(asked[0]?.b3)
      }),
    )
  })
})
