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
