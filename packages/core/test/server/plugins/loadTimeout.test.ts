import { fileURLToPath } from "node:url"
import { type Plugin, PluginManifest, type Refused } from "@daive/sdk/contracts"
import type { FileSpec } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Context, Effect, Fiber, Layer, Scope } from "effect"
import { TestClock } from "effect/testing"
import type { PluginSource } from "../../../src/project/index.ts"
import { Home, PluginGate, Redactor } from "../../../src/server/platform/index.ts"
import {
  DynamicImportLoader,
  LOAD_TIMEOUT,
  PluginEnvFactory,
  PluginLoader,
  Plugins,
} from "../../../src/server/plugins/index.ts"
import { keyOf } from "../../helpers.ts"

/** An entry whose import never settles, read by the real loader. */
const UNSETTLED = fileURLToPath(new URL("../../fixtures/unsettled/index.ts", import.meta.url))

/** A plugin of the test: its server side, as its entry exports it, and the plugins it needs. */
interface Fake {
  readonly id: string
  readonly layer?: Layer.Layer<never, unknown>
  readonly entry?: string
  readonly dependencies?: ReadonlyArray<string>
  /** Whether what the core puts in place for it takes a finalizer that never ends. */
  readonly hangsOnClose?: boolean
}

const sourceOf = ({ id, entry, dependencies }: Fake): PluginSource => ({
  id,
  directory: `/plugins/${id}`,
  origin: "local",
  packageName: undefined,
  version: undefined,
  manifest: new PluginManifest({
    id,
    name: id,
    description: "A plugin of the test.",
    category: "tooling",
    ...(dependencies === undefined ? {} : { dependencies }),
  }),
  entries: { server: entry ?? `/plugins/${id}/src/server/index.ts` },
  options: {},
})

/** Imports what `fakes` export, and `UNSETTLED` as Node does; gives every plugin nothing. */
const portsOf = (fakes: ReadonlyArray<Fake>) =>
  Layer.mergeAll(
    Layer.effect(
      PluginLoader,
      Effect.gen(function* () {
        const real = yield* PluginLoader
        return PluginLoader.of({
          load: (file): Effect.Effect<unknown, Refused> => {
            if (file === UNSETTLED) return real.load(file)
            const fake = fakes.find((one) => sourceOf(one).entries.server === file)
            return Effect.succeed({ id: fake?.id, layer: fake?.layer })
          },
          renew: null,
          renews: () => false,
        })
      }),
    ).pipe(Layer.provide(DynamicImportLoader.layer)),
    Layer.succeed(
      PluginEnvFactory,
      PluginEnvFactory.of({
        make: (plugin, scope) =>
          Effect.as(
            fakes.find((one) => one.id === plugin.manifest.id)?.hangsOnClose === true
              ? Scope.addFinalizer(scope, Effect.never)
              : Effect.void,
            Context.empty() as never,
          ),
        declareWithoutServer: () => Effect.void,
        storeFingerprintOf: () => null,
      }),
    ),
    PluginGate.layer(new Map()),
    Redactor.layer,
    // Nothing turned off, read without the disk: only a load that hangs makes the clock move.
    Layer.succeed(Home, {
      file: <A, I>(name: string, spec: FileSpec<A, I>) =>
        Effect.succeed({
          path: name,
          read: Effect.succeed(spec.empty),
          write: () => Effect.void,
          update: () => Effect.succeed(spec.empty),
        }),
    } as unknown as Home["Service"]),
  )

/**
 * The plugins once the host has loaded `fakes`, moving the test clock by `LOAD_TIMEOUT` until it
 * has, and how many times it had to.
 */
const started = (fakes: ReadonlyArray<Fake>) =>
  Effect.gen(function* () {
    const fiber = yield* Layer.build(Plugins.layer(fakes.map(sourceOf))).pipe(
      Effect.provide(portsOf(fakes)),
      Effect.forkChild,
    )
    let waits = 0
    while (fiber.pollUnsafe() === undefined) {
      // Real time, for a real import to reach where it waits.
      yield* TestClock.withLive(Effect.sleep("10 millis"))
      yield* TestClock.adjust(LOAD_TIMEOUT)
      waits += 1
    }
    const context = yield* Fiber.join(fiber)
    return { plugins: yield* Context.get(context, Plugins).list, waits }
  })

const stateOf = (plugins: ReadonlyArray<Plugin>, id: string) => {
  const plugin = plugins.find((one) => one.manifest.id === id)
  return { state: plugin?.state, error: keyOf(plugin?.error) }
}

/** Waits, in real time, until `done` holds. */
const eventually = (done: () => boolean) =>
  Effect.gen(function* () {
    for (let tries = 0; tries < 100 && !done(); tries++) {
      yield* TestClock.withLive(Effect.sleep("10 millis"))
    }
    return done()
  })

describe("a plugin whose load never ends", () => {
  it.effect("is failed past the delay, its scope closed, and the plugins after it load", () =>
    Effect.gen(function* () {
      const released: Array<string> = []
      const { plugins, waits } = yield* started([
        {
          id: "stuck",
          layer: Layer.effectDiscard(
            Effect.gen(function* () {
              yield* Effect.addFinalizer(() => Effect.sync(() => released.push("stuck")))
              return yield* Effect.never
            }),
          ),
        },
        { id: "needs-stuck", layer: Layer.empty, dependencies: ["stuck"] },
        { id: "after", layer: Layer.empty },
      ])
      assert.deepStrictEqual(stateOf(plugins, "stuck"), {
        state: "failed",
        error: "core.plugins.loadTimedOut",
      })
      assert.deepStrictEqual(plugins.find((one) => one.manifest.id === "stuck")?.error, {
        key: "core.plugins.loadTimedOut",
        params: { ms: 30_000 },
      })
      // One that needs it fails as when it cannot be loaded.
      assert.deepStrictEqual(stateOf(plugins, "needs-stuck"), {
        state: "failed",
        error: "core.plugins.needsFailed",
      })
      assert.deepStrictEqual(stateOf(plugins, "after"), { state: "active", error: null })
      assert.strictEqual(waits, 1)
      assert.isTrue(yield* eventually(() => released.includes("stuck")))
    }).pipe(Effect.scoped),
  )

  it.effect("is failed past the delay when the import of its entry never settles", () =>
    Effect.gen(function* () {
      const { plugins } = yield* started([
        { id: "unsettled", entry: UNSETTLED },
        { id: "after", layer: Layer.empty },
      ])
      assert.deepStrictEqual(stateOf(plugins, "unsettled"), {
        state: "failed",
        error: "core.plugins.loadTimedOut",
      })
      assert.deepStrictEqual(stateOf(plugins, "after"), { state: "active", error: null })
    }).pipe(Effect.scoped),
  )

  it.effect("keeps why its layer failed when a finalizer of that layer hangs, and goes on", () =>
    Effect.gen(function* () {
      const { plugins, waits } = yield* started([
        {
          id: "hangs",
          layer: Layer.effectDiscard(
            Effect.gen(function* () {
              yield* Effect.addFinalizer(() => Effect.never)
              return yield* Effect.die(new Error("It breaks once it holds something."))
            }),
          ),
        },
        { id: "after", layer: Layer.empty },
      ])
      const hangs = plugins.find((one) => one.manifest.id === "hangs")
      assert.strictEqual(hangs?.state, "failed")
      assert.deepStrictEqual(hangs?.error, { literal: "It breaks once it holds something." })
      assert.deepStrictEqual(stateOf(plugins, "after"), { state: "active", error: null })
      assert.strictEqual(waits, 1)
    }).pipe(Effect.scoped),
  )

  it.effect("keeps why it failed when the close of its scope hangs, and goes on", () =>
    Effect.gen(function* () {
      const { plugins, waits } = yield* started([
        {
          id: "hangs",
          hangsOnClose: true,
          layer: Layer.effectDiscard(Effect.die(new Error("It breaks."))),
        },
        { id: "after", layer: Layer.empty },
      ])
      const hangs = plugins.find((one) => one.manifest.id === "hangs")
      assert.strictEqual(hangs?.state, "failed")
      assert.deepStrictEqual(hangs?.error, { literal: "It breaks." })
      assert.deepStrictEqual(stateOf(plugins, "after"), { state: "active", error: null })
      assert.strictEqual(waits, 1)
    }).pipe(Effect.scoped),
  )
})
