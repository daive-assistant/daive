import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { HelloMessages } from "../src/messages.ts"
import { HelloRpcs } from "../src/shared/rpcs.ts"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

layer(TestApp({ plugins: [PLUGIN] }), { excludeTestServices: true })("the hello plugin", (it) => {
  describe("its greeting", () => {
    it.effect("is loaded and active", () =>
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
          [{ id: "hello", state: "active", server: true, web: true }],
        )
      }),
    )

    it.effect("answers in its own words, and counts every greeting in its file", () =>
      Effect.gen(function* () {
        const client = yield* pluginClient("hello", HelloRpcs)
        const first = yield* client.Greet({ name: "Ada" })
        const second = yield* client.Greet({ name: "Ada" })
        assert.strictEqual(second.count, first.count + 1)
        assert.deepStrictEqual(
          second.text,
          HelloMessages.text("greeting", { name: "Ada", count: second.count }),
        )
      }),
    )
  })
})
