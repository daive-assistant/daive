import { serveFake } from "@daive/sandbox/testing"
import { Effect, SubscriptionRef } from "effect"
import gitlab from "../src/sandbox/index.ts"
import { FakeWorld, WORLD_KEY } from "../src/sandbox/state.ts"
import { initialWorld } from "../src/sandbox/world.ts"

/** The sandbox's fake GitLab as the tests serve it (`serveFake`), with its world at hand. */
export const fakeGitLab = Effect.gen(function* () {
  const fake = yield* serveFake(gitlab)
  const world = yield* fake.store.ref(WORLD_KEY, FakeWorld, () => initialWorld(Date.now()))
  return {
    ...fake,
    world,
    /** Moves the world: what GitLab says from the next request on. */
    change: (f: (held: FakeWorld, now: number) => FakeWorld) =>
      SubscriptionRef.update(world, (held) => f(held, Date.now())),
  }
})
