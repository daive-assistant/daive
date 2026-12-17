import { fileURLToPath } from "node:url"
import { coreClient, TestApp } from "@daive/sandbox/testing"
import { assert, layer } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ plugins: [PLUGIN] }), { excludeTestServices: true })("the agents plugin", (it) => {
  it.effect("loads, and brings the kind of action agent to the catalog", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const snapshot = yield* client.WatchCatalog().pipe(
        Stream.filter((one) => one.actionKinds.some((kind) => kind.kind === "agent")),
        Stream.runHead,
        Effect.timeout("10 seconds"),
        Effect.map(Option.getOrThrow),
      )
      assert.deepStrictEqual(
        snapshot.actionKinds.map((kind) => [kind.kind, kind.plugin]),
        [
          ["session", "core"],
          ["agent", "agents"],
        ],
      )
    }),
  )
})
