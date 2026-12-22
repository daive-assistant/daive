import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { until } from "../src/testing/index.ts"

describe("until", () => {
  it.live("gives the first element accepted", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* until(Stream.make(1, 2, 3), (n) => n > 1), 2)
    }),
  )

  it.live("says the last element that came when none was accepted in time", () =>
    Effect.gen(function* () {
      const stream = Stream.concat(Stream.make({ status: "queued" }), Stream.never)
      const error = yield* Effect.flip(until(stream, () => false, "50 millis"))
      assert.strictEqual(error._tag, "TimeoutError")
      assert.include(error.message, '{"status":"queued"}')
    }),
  )
})
