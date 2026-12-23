import { serveFake } from "@daive/sandbox/testing"
import { Effect, SubscriptionRef } from "effect"
import notion from "../src/sandbox/index.ts"
import { ASKED_KEY, Asked, FakeNotion, NOTHING_ASKED, WORLD_KEY } from "../src/sandbox/state.ts"
import { initialWorld } from "../src/sandbox/world.ts"

/** The sandbox's fake Notion as the tests serve it (`serveFake`), its world and its counts at hand. */
export const fakeNotion = Effect.gen(function* () {
  const fake = yield* serveFake(notion)
  const world = yield* fake.store.ref(WORLD_KEY, FakeNotion, () => initialWorld(Date.now()))
  const asked = yield* fake.store.ref(ASKED_KEY, Asked, () => NOTHING_ASKED)
  return {
    ...fake,
    world,
    /** How many times it was asked `route` (`GET /v1/pages/{id}`). */
    askedOf: (route: string) =>
      Effect.map(SubscriptionRef.get(asked), ({ counts }) => counts[route] ?? 0),
    /** Moves the world: what Notion says from the next request on. */
    change: (f: (held: FakeNotion, now: number) => FakeNotion) =>
      SubscriptionRef.update(world, (held) => f(held, Date.now())),
  }
})
