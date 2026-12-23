import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, saveSecret, TestApp, until } from "@daive/sandbox/testing"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { NotionPlugin } from "../src/shared/index.ts"

/** The project of the example, which lists this plugin alone. */
const PROJECT = fileURLToPath(new URL("../../../examples/notion", import.meta.url))

layer(TestApp({ project: PROJECT }), { excludeTestServices: true })("the Notion plugin", (it) => {
  describe("on a project that lists it", () => {
    it.effect("is loaded and active, on every side", () =>
      Effect.gen(function* () {
        const core = yield* coreClient
        const plugins = yield* core
          .WatchPlugins()
          .pipe(Stream.runHead, Effect.map(Option.getOrThrow))
        assert.deepStrictEqual(
          plugins.map(({ manifest, state, server, web }) => ({
            id: manifest.id,
            state,
            server,
            web,
          })),
          [{ id: "notion", state: "active", server: true, web: true }],
        )
      }),
    )

    it.effect("says that it is not set up, then that it is once a token is saved", () =>
      Effect.gen(function* () {
        const notion = yield* pluginClient(NotionPlugin)
        const before = yield* until(notion.WatchNotion(), () => true)
        assert.deepStrictEqual(before, { _tag: "NotConfigured" })

        const core = yield* coreClient
        // Nothing listens there: no test reaches the real Notion.
        yield* core.SetPluginSettings({ plugin: "notion", values: { url: "http://127.0.0.1:9" } })
        yield* saveSecret({ owner: "notion", name: "token", value: "ntn_test" })
        const after = yield* until(notion.WatchNotion(), (state) => state._tag === "Ready")
        assert.strictEqual(after._tag, "Ready")
        if (after._tag === "Ready") {
          assert.deepStrictEqual(after.followed, [])
          assert.deepStrictEqual(after.opened, [])
          assert.isFalse(after.writes)
        }
      }),
    )
  })
})
