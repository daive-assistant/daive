import { assert, describe, layer } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { coreClient, TestApp } from "../../../src/testing/index.ts"

layer(TestApp(), { excludeTestServices: true })("quota over WebSocket", (it) => {
  describe("WatchQuota", () => {
    it.effect("sends the windows of my plan at once: the session's, the week's, a model's", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const [windows = []] = yield* client.WatchQuota().pipe(Stream.take(1), Stream.runCollect)
        assert.deepStrictEqual(
          windows.map((window) => [window.kind, window.model]),
          [
            ["session", null],
            ["week", null],
            ["model", "Fable"],
          ],
        )
        for (const window of windows) {
          assert.isAtLeast(window.utilization, 0)
          assert.isAtMost(window.utilization, 100)
        }
      }),
    )
  })
})
