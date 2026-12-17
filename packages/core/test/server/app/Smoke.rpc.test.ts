import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"

/** One call per core RPC group, over the one WebSocket of `/rpc`: each group is served. */
layer(TestApp(), { excludeTestServices: true })("every core RPC group", (it) => {
  describe("is served on /rpc", () => {
    it.effect("PlatformRpcs", () =>
      Effect.map(
        Effect.flatMap(coreClient, (client) => client.ListAppInfo()),
        (info) => assert.strictEqual(info.mode, "test"),
      ),
    )

    it.effect("PluginRpcs", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* first((yield* coreClient).WatchPlugins()), [])
      }),
    )

    it.effect("SessionRpcs", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* first((yield* coreClient).WatchSessions()), [])
      }),
    )

    it.effect("SettingsRpcs", () =>
      Effect.gen(function* () {
        const preferences = yield* first((yield* coreClient).WatchPreferences())
        assert.strictEqual(preferences.theme, "system")
      }),
    )

    it.effect("StoreRpcs", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        assert.deepStrictEqual(yield* first(client.WatchDataSources()), [])
        assert.deepStrictEqual(yield* client.ListStoreInfo(), [])
        const error = yield* Effect.flip(client.RebuildStore({ owner: "nobody" }))
        assert.strictEqual(keyOf(error), "core.store.unknownStore")
      }),
    )

    it.effect("EventRpcs", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        // The core's own kinds alone: no plugin is loaded.
        const kinds = yield* first(client.WatchEventKinds())
        assert.isAbove(kinds.length, 0)
        assert.isTrue(kinds.every((kind) => kind.owner === "core"))
        assert.strictEqual((yield* first(client.WatchEvents({ filter: {} }))).total, 0)
      }),
    )

    it.effect("NotificationRpcs", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        assert.deepStrictEqual(yield* first(client.WatchNotifications()), [])
        const kinds = yield* first(client.WatchNoticeKinds())
        assert.isTrue(kinds.every((kind) => kind.source === "core"))
        assert.isAbove(kinds.length, 0)
      }),
    )

    it.effect("RunRpcs", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        assert.deepStrictEqual(yield* first(client.WatchRuns({ limit: 10 })), [])
        const error = yield* Effect.flip(client.StopRun({ id: "nowhere" }))
        assert.strictEqual(keyOf(error), "core.run.unknown")
      }),
    )

    it.effect("WorkspaceRpcs", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        assert.deepStrictEqual(yield* first(client.WatchWorkspaces()), [])
        const error = yield* Effect.flip(client.ListFolders({ path: "/nowhere/at/all" }))
        assert.strictEqual(keyOf(error), "core.workspaces.pathMissing")
      }),
    )
  })
})
