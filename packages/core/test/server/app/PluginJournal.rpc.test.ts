import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Logger, References } from "effect"
import { coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { TallyRpcs } from "../../fixtures/plugins/tally/src/shared/rpcs.ts"
import { first, TALLY } from "../../helpers.ts"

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
        const tally = yield* pluginClient("tally", TallyRpcs)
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
        const tally = yield* pluginClient("tally", TallyRpcs)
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

    it.effect("says whether it was recorded: the same occurrence is recorded once", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient("tally", TallyRpcs)
        const entry = { name: "tick.added", id: 30, data: { parity: "even" } }
        assert.isTrue(yield* tally.Record({ ...entry, key: "30:t1" }))
        assert.isFalse(yield* tally.Record({ ...entry, key: "30:t1" }))
        // Another occurrence of the same event, by its key.
        assert.isTrue(yield* tally.Record({ ...entry, key: "30:t2" }))
        assert.strictEqual((yield* tally.History({ id: 30 })).length, 2)
      }),
    )
  })

  describe("an entry the events refuse", () => {
    it.effect("is a bug of the plugin: logged as its own, and nothing is recorded", () =>
      Effect.gen(function* () {
        const tally = yield* pluginClient("tally", TallyRpcs)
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
