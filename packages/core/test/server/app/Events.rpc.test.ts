import { join } from "node:path"
import {
  CORE_EVENT_KINDS,
  CORE_EVENTS_OWNER,
  dataSourceId,
  type EventsView,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Stream } from "effect"
import { EVENTS_FOLDER } from "../../../src/server/events/index.ts"
import { Home } from "../../../src/server/platform/index.ts"
import { coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { TallyRpcs } from "../../fixtures/plugins/tally/src/shared/rpcs.ts"
import { eventually, first, keyOf, TALLY } from "../../helpers.ts"

const TICKS = dataSourceId("tally", "ticks", "all")

layer(TestApp({ plugins: [TALLY] }), { excludeTestServices: true })(
  "events over WebSocket",
  (it) => {
    describe("the kinds of event", () => {
      it.effect(
        "are the core's, then those the plugins declared, named whole, about kinds named whole",
        () =>
          Effect.gen(function* () {
            const all = yield* first((yield* coreClient).WatchEventKinds())
            // The core's own come first, as the contracts list them.
            assert.deepStrictEqual(
              all.filter((kind) => kind.owner === CORE_EVENTS_OWNER).map((kind) => kind.name),
              CORE_EVENT_KINDS.map((kind) => kind.name),
            )
            const kinds = all.filter((kind) => kind.owner !== CORE_EVENTS_OWNER)
            assert.deepStrictEqual(
              kinds.map(({ name, owner, entity, version, data }) => ({
                name,
                owner,
                entity,
                version,
                data,
              })),
              [
                {
                  name: "tally.tick.added",
                  owner: "tally",
                  entity: "tally.tick",
                  version: 1,
                  data: { record: { parity: "string" }, required: ["parity"] },
                },
                {
                  name: "tally.tick.flipped",
                  owner: "tally",
                  entity: "tally.tick",
                  version: 1,
                  data: { record: { parity: "string" }, required: ["parity"] },
                },
                {
                  name: "tally.reset",
                  owner: "tally",
                  entity: undefined,
                  version: 1,
                  data: { record: {} },
                },
              ],
            )
            assert.strictEqual(keyOf(kinds[0]?.label), "tally.tickAddedEvent")
          }),
      )
    })

    describe("the events a plugin dispatches", () => {
      it.effect("reach every page that watches, at once and then as they come", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const tally = yield* pluginClient("tally", TallyRpcs)
          const filter = { names: ["tally.reset"] }
          assert.strictEqual((yield* first(client.WatchEvents({ filter }))).total, 0)
          const watching = yield* client.WatchEvents({ filter }).pipe(
            Stream.takeUntil((view: EventsView) => view.total === 1),
            Stream.runCollect,
            Effect.forkChild,
          )
          const { event, duplicate } = yield* tally.Dispatch({ name: "tally.reset" })
          assert.isFalse(duplicate)
          const views = yield* Fiber.join(watching)
          const last = views.at(-1)
          assert.deepStrictEqual(
            last?.events.map((one) => one.id),
            [event.id],
          )
          // Recorded under the plugin's own id, as its own words, against its declared kind.
          assert.deepStrictEqual(event.source, { owner: "tally" })
          assert.strictEqual(event.trust, "own")
          assert.strictEqual(event.kindVersion, 1)
          // Every name kept is told, whatever the filter.
          assert.isTrue(last?.names.some((name) => name.name === "tally.reset"))
        }),
      )

      it.effect("are its own or custom ones: any other is refused, with why", () =>
        Effect.gen(function* () {
          const tally = yield* pluginClient("tally", TallyRpcs)
          const refusalOf = (name: string) =>
            Effect.map(Effect.flip(tally.Dispatch({ name })), keyOf)
          assert.strictEqual(yield* refusalOf("greeter.hello"), "core.events.refused.namespace")
          assert.strictEqual(
            yield* refusalOf("core.session.finished"),
            "core.events.refused.namespace",
          )
          assert.strictEqual(yield* refusalOf("tally.unheard"), "core.events.refused.undeclared")
          assert.strictEqual(yield* refusalOf("Not a name"), "core.events.refused.name")
          // One about a row of its store goes with that row: the journal's work.
          assert.strictEqual(yield* refusalOf("tally.tick.added"), "core.events.refused.entity")

          const custom = yield* tally.Dispatch({
            name: "custom.build.finished",
            data: { ok: true },
          })
          assert.deepStrictEqual(custom.event.source, { owner: "tally" })
          assert.deepStrictEqual(custom.event.data, { ok: true })
          assert.isUndefined(custom.event.kindVersion)
        }),
      )

      it.effect("are dispatched once for a name and a key", () =>
        Effect.gen(function* () {
          const tally = yield* pluginClient("tally", TallyRpcs)
          const once = yield* tally.Dispatch({ name: "tally.reset", key: "monday" })
          const twice = yield* tally.Dispatch({ name: "tally.reset", key: "monday" })
          assert.isFalse(once.duplicate)
          assert.isTrue(twice.duplicate)
          assert.strictEqual(twice.event.id, once.event.id)
        }),
      )

      it.effect("are read by a plugin that follows them, in order, and kept in the home", () =>
        Effect.gen(function* () {
          const tally = yield* pluginClient("tally", TallyRpcs)
          yield* tally.Dispatch({ name: "custom.first" })
          yield* tally.Dispatch({ name: "custom.second" })
          const followed = yield* eventually(tally.Followed(), (names) =>
            names.includes("custom.second"),
          )
          assert.isBelow(followed.indexOf("custom.first"), followed.indexOf("custom.second"))
          assert.isAtLeast(followed.indexOf("custom.first"), 0)
          const fs = yield* FileSystem.FileSystem
          const days = yield* fs.readDirectory(join((yield* Home).directory, EVENTS_FOLDER))
          assert.isTrue(days.some((name) => name.endsWith(".jsonl")))
        }).pipe(Effect.provide(NodeServices.layer)),
      )
    })

    describe("what a data source read", () => {
      it.effect("is told once: a new row is an event about it, a row read again is none", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const tally = yield* pluginClient("tally", TallyRpcs)
          // The first read of the instance tells nobody: it has ended before a tick is added.
          yield* first(client.WatchDataSources(), (all) =>
            all.some((one) => one.id === TICKS && one.readAt !== null),
          )
          const count = yield* tally.Bump()
          yield* client.RefreshDataSource({ id: TICKS })
          yield* client.RefreshDataSource({ id: TICKS })
          const entity = { kind: "tally.tick", id: String(count) }
          const view = yield* first(client.WatchEvents({ filter: { entity } }))
          assert.strictEqual(view.total, 1)
          const [event] = view.events
          assert.strictEqual(event?.name, "tally.tick.added")
          assert.deepStrictEqual(event?.entity, entity)
          assert.deepStrictEqual(event?.data, { parity: count % 2 === 0 ? "even" : "odd" })
          assert.strictEqual(event?.key, String(count))
        }),
      )
    })
  },
)
