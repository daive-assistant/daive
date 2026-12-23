import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Fiber, Scope } from "effect"
import { TestClock } from "effect/testing"
import { makeHand } from "../src/server/application/Hand.ts"

const gesture = (hand: ReturnType<typeof makeHand>) =>
  hand.gate.withPermits(1)(Effect.succeed("done"))

describe("the hand", () => {
  it.effect("holds Claude's gestures while I drive", () =>
    Effect.gen(function* () {
      const hand = makeHand(Effect.void, yield* Effect.scope)
      yield* hand.watched
      yield* hand.take
      yield* hand.take
      const waiting = yield* Effect.forkChild(gesture(hand))
      yield* TestClock.adjust("1 hour")
      assert.isUndefined(waiting.pollUnsafe())
      yield* hand.give
      assert.strictEqual(yield* Fiber.join(waiting), "done")
    }),
  )

  it.effect("is given from inside a gesture without waiting for a take in line", () =>
    Effect.gen(function* () {
      const hand = makeHand(Effect.void, yield* Effect.scope)
      const taking = yield* hand.gate.withPermits(1)(
        Effect.gen(function* () {
          const taking = yield* Effect.forkChild(hand.take, { startImmediately: true })
          yield* hand.give
          return taking
        }),
      )
      yield* Fiber.join(taking)
      assert.isTrue(hand.mine())
    }),
  )

  it.effect("goes back by itself once no panel has shown the session for 30 s", () =>
    Effect.gen(function* () {
      const hand = makeHand(Effect.void, yield* Effect.scope)
      const panel = yield* Scope.make()
      yield* hand.watched.pipe(Scope.provide(panel))
      yield* hand.take
      yield* Scope.close(panel, Exit.void)
      yield* TestClock.adjust("20 seconds")
      // A panel that comes back keeps it.
      const again = yield* Scope.make()
      yield* hand.watched.pipe(Scope.provide(again))
      yield* TestClock.adjust("1 hour")
      assert.isTrue(hand.mine())
      yield* Scope.close(again, Exit.void)
      yield* TestClock.adjust("30 seconds")
      assert.isFalse(hand.mine())
      assert.strictEqual(yield* gesture(hand), "done")
    }),
  )
})
