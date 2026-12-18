import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Fiber, Stream } from "effect"
import { TestClock } from "effect/testing"
import { PluginGate, SETTLE_MS } from "../../../src/server/platform/index.ts"

const gate = PluginGate.layer(new Map([["agent", "agents"]]))
const call = { kind: "call", label: "greet", href: null } as const

describe("PluginGate", () => {
  it.effect("is busy while a call runs, and a second call still passes", () =>
    Effect.gen(function* () {
      const plugins = yield* PluginGate
      const release = yield* Deferred.make<void>()
      const entered = yield* Deferred.make<void>()
      const running = yield* plugins
        .within(
          "hello",
          call,
          Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
        )
        .pipe(Effect.forkChild)
      yield* Deferred.await(entered)
      const closed = yield* plugins.close("hello")
      assert.strictEqual(closed._tag, "Busy")
      if (closed._tag === "Busy")
        assert.deepStrictEqual(
          closed.busy.map((one) => one.label),
          ["greet"],
        )
      // Busy closes nothing: what the counted call calls in turn passes.
      assert.strictEqual(yield* plugins.within("hello", call, Effect.succeed(1)), 1)
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(running)
      assert.strictEqual((yield* plugins.close("hello"))._tag, "Closed")
    }).pipe(Effect.provide(gate)),
  )

  it.effect("holds a call while closed, until it opens again", () =>
    Effect.gen(function* () {
      const plugins = yield* PluginGate
      assert.strictEqual((yield* plugins.close("hello"))._tag, "Closed")
      const held = yield* plugins
        .within("hello", call, Effect.succeed("new"))
        .pipe(Effect.forkChild)
      // Another plugin, and the core, are never held.
      assert.strictEqual(yield* plugins.within("other", call, Effect.succeed(2)), 2)
      assert.strictEqual(yield* plugins.within("core", call, Effect.succeed(3)), 3)
      yield* Effect.yieldNow
      assert.isUndefined(held.pollUnsafe())
      yield* plugins.reopen("hello")
      assert.strictEqual(yield* Fiber.join(held), "new")
    }).pipe(Effect.provide(gate)),
  )

  it.effect("tells what runs, as it comes and goes", () =>
    Effect.gen(function* () {
      const plugins = yield* PluginGate
      const release = yield* Deferred.make<void>()
      const seen = yield* plugins
        .busy("hello")
        .pipe(Stream.take(3), Stream.runCollect, Effect.forkChild)
      yield* Effect.yieldNow
      const running = yield* plugins
        .within("hello", { kind: "run", label: "fix-ci", href: "/runs/1" }, Deferred.await(release))
        .pipe(Effect.forkChild)
      yield* Effect.yieldNow
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(running)
      const told = yield* Fiber.join(seen)
      assert.deepStrictEqual(
        told.map((busy) => busy.map((one) => one.label)),
        [[], ["fix-ci"], []],
      )
    }).pipe(Effect.provide(gate)),
  )

  it.effect("settles at once when nothing is closed, and goes on after SETTLE_MS otherwise", () =>
    Effect.gen(function* () {
      const plugins = yield* PluginGate
      yield* plugins.settled
      yield* plugins.close("hello")
      const waiting = yield* plugins.settled.pipe(Effect.forkChild)
      yield* Effect.yieldNow
      assert.isUndefined(waiting.pollUnsafe())
      yield* TestClock.adjust(SETTLE_MS)
      yield* Fiber.join(waiting)
      // Reopened, it settles at once again.
      const next = yield* plugins.settled.pipe(Effect.forkChild)
      yield* plugins.reopen("hello")
      yield* Fiber.join(next)
    }).pipe(Effect.provide(gate)),
  )

  it.effect("names the owner of an action kind, the core when none lists it", () =>
    Effect.gen(function* () {
      const plugins = yield* PluginGate
      assert.strictEqual(plugins.ownerOfKind("agent"), "agents")
      assert.strictEqual(plugins.ownerOfKind("session"), "core")
    }).pipe(Effect.provide(gate)),
  )
})
