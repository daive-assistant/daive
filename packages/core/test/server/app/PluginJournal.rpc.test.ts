import { dataSourceId, EVENT_LIMITS } from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Logger, References } from "effect"
import { coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import { eventually, first, TALLY } from "../../helpers.ts"

/** The one instance of Tally's data source, as the core names it. */
const TICKS = dataSourceId("tally", "ticks", "all")

/** Every line the app logs, with the plugin and the event its annotations name. */
const logged: Array<{
  readonly message: unknown
  readonly plugin: unknown
  readonly event: unknown
  readonly refusal: unknown
}> = []
const Collected = Logger.layer([
  Logger.make(({ message, fiber }) => {
    const annotations = fiber.getRef(References.CurrentLogAnnotations)
    logged.push({
      message,
      plugin: annotations.plugin,
      event: annotations.event,
      refusal: annotations.refusal,
    })
  }),
])

/** The entries the journal refused, as the log tells them. */
const refusals = () =>
  logged.filter(({ message }) => JSON.stringify(message).includes("A journal entry was refused"))

layer(TestApp({ plugins: [TALLY] }).pipe(Layer.provide(Collected)), {
  excludeTestServices: true,
})("a plugin's journal", (it) => {
  describe("an entry about a row of its store", () => {
    it.effect("is an event of the plugin's own, about that row, which everyone reads", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        yield* tally.Record({ name: "tick.added", id: 7, data: { parity: "odd" } })
        const history = yield* tally.History({ id: 7 })
        assert.strictEqual(history.length, 1)
        const [event] = history
        assert.strictEqual(event?.name, "tally.tick.added")
        assert.deepStrictEqual(event?.entity, { kind: "tally.tick", id: "7" })
        assert.deepStrictEqual(event?.source, { owner: "tally" })
        assert.strictEqual(event?.trust, "own")
        assert.deepStrictEqual(event?.data, { parity: "odd" })
        // The same event, as a page reads it.
        const view = yield* first(
          (yield* coreClient).WatchEvents({
            filter: { entity: { kind: "tally.tick", id: "7" } },
          }),
        )
        assert.deepStrictEqual(
          view.events.map((one) => one.id),
          [event?.id],
        )
      }),
    )

    it.effect("is read back with the others about that row alone, the newest first", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        yield* tally.Record({ name: "tick.added", id: 8, data: { parity: "even" } })
        yield* tally.Record({ name: "tick.added", id: 8, data: { parity: "odd" } })
        const history = yield* tally.History({ id: 8 })
        assert.deepStrictEqual(
          history.map((event) => event.data.parity),
          ["odd", "even"],
        )
        assert.deepStrictEqual(yield* tally.History({ id: 9 }), [])
      }),
    )

    it.effect("is read back with as many as asked, past what a page of events shows", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        const count = EVENT_LIMITS.page + 20
        yield* Effect.forEach(
          Array.from({ length: count }, (_, n) => `40:${n}`),
          (key) => tally.Record({ name: "tick.added", id: 40, data: { parity: "even" }, key }),
          { discard: true },
        )
        assert.lengthOf(yield* tally.History({ id: 40, limit: 2 * count }), count)
        assert.lengthOf(yield* tally.History({ id: 40, limit: 3 }), 3)
        assert.lengthOf(yield* tally.History({ id: 40 }), 100)
      }),
    )

    it.effect("says whether it was recorded: the same occurrence is recorded once", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        const entry = { name: "tick.added", id: 30, data: { parity: "even" } }
        assert.isTrue(yield* tally.Record({ ...entry, key: "30:t1" }))
        assert.isFalse(yield* tally.Record({ ...entry, key: "30:t1" }))
        // Another occurrence of the same event, by its key.
        assert.isTrue(yield* tally.Record({ ...entry, key: "30:t2" }))
        assert.strictEqual((yield* tally.History({ id: 30 })).length, 2)
      }),
    )
  })

  describe("an entry about a row the plugin changed itself", () => {
    it.effect("is Daive's own while the read that found its write is told, and only then", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        // After the first read of the instance, which tells nobody.
        yield* first(client.WatchDataSources(), (all) =>
          all.some((one) => one.id === TICKS && one.readAt !== null),
        )
        const id = yield* tally.Bump()
        yield* client.RefreshDataSource({ id: TICKS })
        yield* eventually(tally.History({ id }), (history) => history.length === 1)

        // The plugin writes the row itself (`writing`): the read that finds it is no news.
        yield* tally.Flip({ id, own: true })
        yield* client.RefreshDataSource({ id: TICKS })
        const own = yield* eventually(tally.History({ id }), (history) => history.length === 2)
        assert.strictEqual(own[0]?.name, "tally.tick.flipped")
        assert.deepStrictEqual(own[0]?.scope, { byDaive: true })
        // What it recorded about the row before its write is not marked.
        assert.strictEqual(own[1]?.name, "tally.tick.added")
        assert.isUndefined(own[1]?.scope)

        // Someone else changes the same row later: news again.
        yield* tally.Flip({ id, own: false })
        yield* client.RefreshDataSource({ id: TICKS })
        const theirs = yield* eventually(tally.History({ id }), (history) => history.length === 3)
        assert.strictEqual(theirs[0]?.name, "tally.tick.flipped")
        assert.isUndefined(theirs[0]?.scope)

        // Outside a read, an entry about the row is never marked, the plugin's own write or not.
        yield* tally.Record({ name: "tick.flipped", id, data: { parity: "odd" } })
        const recorded = yield* tally.History({ id })
        assert.strictEqual(recorded.length, 4)
        assert.isUndefined(recorded[0]?.scope)
      }),
    )
  })

  describe("an entry the events refuse", () => {
    it.effect("is a bug of the plugin: logged as its own, and nothing is recorded", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient(Tally)
        const before = refusals().length
        // An event it did not declare, fields that do not follow it, a kind it is not about.
        assert.isFalse(yield* tally.Record({ name: "tick.melted", id: 20 }))
        yield* tally.Record({ name: "tick.added", id: 20, data: { parity: 3 } })
        yield* tally.Record({ name: "tick.added", id: 20, kind: "thing", data: { parity: "odd" } })
        // An event that is about no row is not the journal's.
        yield* tally.Record({ name: "reset", id: 20 })
        assert.deepStrictEqual(yield* tally.History({ id: 20 }), [])
        assert.deepStrictEqual(yield* tally.History({ id: 20, kind: "thing" }), [])
        const told = refusals().slice(before)
        assert.deepStrictEqual(
          told.map(({ plugin, event }) => ({ plugin, event })),
          [
            { plugin: "tally", event: "tally.tick.melted" },
            { plugin: "tally", event: "tally.tick.added" },
            { plugin: "tally", event: "tally.tick.added" },
            { plugin: "tally", event: "tally.reset" },
          ],
        )
        assert.deepStrictEqual(
          told.map(({ refusal }) => JSON.parse(String(refusal)).key),
          [
            "core.events.refused.undeclared",
            "core.events.refused.dataShape",
            "core.events.refused.entity",
            "core.events.refused.entity",
          ],
        )
      }),
    )
  })
})
