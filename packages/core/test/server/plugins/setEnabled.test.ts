import { PluginManifest, PluginsMessages } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin, PluginFiles } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Context, Deferred, Effect, Fiber, FileSystem, Layer, Option, Ref, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import type { PluginSource } from "../../../src/project/index.ts"
import { PluginGate } from "../../../src/server/platform/index.ts"
import {
  coreClient,
  MemoryPluginLoader,
  Plugins,
  pluginClient,
  TestApp,
} from "../../../src/testing/index.ts"
import { keyOf } from "../../helpers.ts"

/** What `base` gives the plugins that need or use it: the version of its code. */
class Word extends Context.Service<Word, { readonly word: string }>()(
  "@daive/test/setEnabled/Word",
) {}

class BaseRpcs extends RpcGroup.make(
  /** Counts once more in its file. */
  Rpc.make("Count", { success: Schema.Number }),
) {}

const Base = definePlugin("base", { rpcs: BaseRpcs })

const COUNTER = {
  schema: Schema.Struct({ version: Schema.Literal(1), count: Schema.Number }),
  version: 1,
  empty: { version: 1, count: 0 },
} as const

const entryOf = (id: string) => `/memory/plugins/${id}/src/server/index.ts`

const sourceOf = (
  id: string,
  needs: { readonly dependencies?: ReadonlyArray<string>; readonly uses?: ReadonlyArray<string> },
): PluginSource => ({
  id,
  directory: `/memory/plugins/${id}`,
  origin: "local",
  packageName: undefined,
  version: undefined,
  manifest: new PluginManifest({
    id,
    name: id.toUpperCase(),
    description: "A plugin of the test.",
    category: "tooling",
    ...needs,
  }),
  entries: { server: entryOf(id) },
  options: {},
})

/** `base`; `needer`, which needs it; `chained`, which needs `needer`; `user`, which uses it. */
const SOURCES = [
  sourceOf("chained", { dependencies: ["needer"] }),
  sourceOf("needer", { dependencies: ["base"] }),
  sourceOf("user", { uses: ["base"] }),
  sourceOf("base", {}),
]

const baseOf = (word: string) =>
  defineServerPlugin(Base, {
    layer: Layer.merge(
      Layer.succeed(Word, { word }),
      BaseRpcs.toLayer(
        Effect.gen(function* () {
          const file = yield* (yield* PluginFiles).file("counter.json", COUNTER)
          return BaseRpcs.of({
            Count: () =>
              Effect.map(
                file.update((value) => ({ ...value, count: value.count + 1 })),
                (value) => value.count,
              ),
          })
        }).pipe(Effect.orDie),
      ),
    ),
  })

/** The code of the plugins, and what each did: the word it found as it loaded, or its unload. */
const makeWorld = () => {
  const log: Array<string> = []
  const reader = (id: string) =>
    defineServerPlugin(definePlugin(id, {}), {
      layer: Layer.effectDiscard(
        Effect.gen(function* () {
          const word = yield* Effect.serviceOption(Word)
          log.push(`${id}: ${Option.match(word, { onNone: () => "none", onSome: (w) => w.word })}`)
          yield* Effect.addFinalizer(() => Effect.sync(() => log.push(`${id} ends`)))
        }),
      ),
    })
  const modules = Ref.makeUnsafe<ReadonlyMap<string, unknown>>(
    new Map<string, unknown>([
      [entryOf("base"), baseOf("one")],
      ...["needer", "chained", "user"].map((id) => [entryOf(id), reader(id)] as const),
    ]),
  )
  return {
    /** What was done since it was last asked. */
    did: () => log.splice(0),
    setBase: (code: unknown) =>
      Ref.update(modules, (held) => new Map(held).set(entryOf("base"), code)),
    app: (home?: string) =>
      TestApp({
        plugins: SOURCES,
        loader: MemoryPluginLoader.layer(modules),
        ...(home === undefined ? {} : { home }),
      }),
  }
}

/** Each plugin as the page shows it: its state, whether I leave it on, and why it does not run. */
const shown = Effect.gen(function* () {
  const all = yield* (yield* Plugins).list
  return Object.fromEntries(
    all.map((one) => [one.manifest.id, [one.state, one.enabled, keyOf(one.error)]]),
  )
})

const ALL_ON = {
  base: ["active", true, null],
  chained: ["active", true, null],
  needer: ["active", true, null],
  user: ["active", true, null],
}

const BASE_OFF = {
  base: ["off", false, null],
  chained: ["off", true, "core.plugins.needsOff"],
  needer: ["off", true, "core.plugins.needsOff"],
  user: ["active", true, null],
}

describe("a plugin I turn off", () => {
  it.live("stops with those that need it, those that use it do without, until I turn it on", () => {
    const world = makeWorld()
    return Effect.gen(function* () {
      const client = yield* coreClient
      assert.strictEqual(yield* (yield* pluginClient(Base)).Count(), 1)
      assert.deepStrictEqual(yield* shown, ALL_ON)
      world.did()

      yield* client.SetPluginEnabled({ id: "base", enabled: false })
      assert.deepStrictEqual(yield* shown, BASE_OFF)
      assert.isNull(yield* (yield* Plugins).rpcOf("base"))
      const stopped = world.did()
      // What needs a plugin ends before it; only what uses it starts again, without it.
      assert.isBelow(stopped.indexOf("chained ends"), stopped.indexOf("needer ends"))
      assert.deepStrictEqual(stopped.toSorted(), [
        "chained ends",
        "needer ends",
        "user ends",
        "user: none",
      ])

      yield* client.SetPluginEnabled({ id: "base", enabled: true })
      assert.deepStrictEqual(yield* shown, ALL_ON)
      assert.deepStrictEqual(world.did().toSorted(), [
        // What it needs itself is `needer`, which gives nothing.
        "chained: none",
        "needer: one",
        "user ends",
        "user: one",
      ])
      // What it keeps stayed.
      assert.strictEqual(yield* (yield* pluginClient(Base)).Count(), 2)
    }).pipe(Effect.scoped, Effect.provide(world.app()))
  })

  it.live("stays off at the next start, none of its code read", () => {
    const world = makeWorld()
    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-plugins-" })
      yield* Effect.gen(function* () {
        yield* (yield* coreClient).SetPluginEnabled({ id: "base", enabled: false })
      }).pipe(Effect.scoped, Effect.provide(world.app(home)))
      world.did()
      // Read, it would fail.
      yield* world.setBase(new Error("It does not import."))
      yield* Effect.gen(function* () {
        assert.deepStrictEqual(yield* shown, BASE_OFF)
        assert.deepStrictEqual(world.did(), ["user: none"])
      }).pipe(Effect.scoped, Effect.provide(world.app(home)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  })

  it.live("is not started by a save, and runs its files as they are once on", () => {
    const world = makeWorld()
    return Effect.gen(function* () {
      const plugins = yield* Plugins
      yield* plugins.setEnabled("base", false)
      world.did()
      yield* world.setBase(baseOf("two"))
      assert.deepStrictEqual(yield* plugins.reload([{ id: "base", files: [] }]), [])
      assert.deepStrictEqual(yield* plugins.reload([{ id: "needer", files: [] }]), [])
      assert.strictEqual(
        keyOf(yield* Effect.flip(plugins.reloadOne("base"))),
        "core.plugins.reloadOff",
      )
      assert.deepStrictEqual(yield* shown, BASE_OFF)

      yield* plugins.setEnabled("base", true)
      assert.include(world.did(), "needer: two")
    }).pipe(Effect.scoped, Effect.provide(world.app()))
  })

  it.live("is refused while something that depends on it runs, and nothing changes", () => {
    const world = makeWorld()
    return Effect.gen(function* () {
      const plugins = yield* Plugins
      const gate = yield* PluginGate
      const entered = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const call = yield* gate
        .within(
          "chained",
          { kind: "call", label: "chained.read", href: null },
          Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
        )
        .pipe(Effect.forkChild)
      yield* Deferred.await(entered)
      world.did()

      const refused = yield* Effect.flip(plugins.setEnabled("base", false))
      assert.deepStrictEqual(
        refused.message,
        PluginsMessages.text("toggleBusy", { first: "chained.read", more: 0 }),
      )
      assert.deepStrictEqual(yield* shown, ALL_ON)
      assert.deepStrictEqual(world.did(), [])
      // Its gate is open again: a call goes through.
      yield* gate.within("base", { kind: "call", label: "base.read", href: null }, Effect.void)

      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(call)
      yield* plugins.setEnabled("base", false)
      assert.deepStrictEqual(yield* shown, BASE_OFF)
    }).pipe(Effect.scoped, Effect.provide(world.app()))
  })

  it.live("is refused when the project does not list it", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.flip(
        (yield* coreClient).SetPluginEnabled({ id: "nope", enabled: false }),
      )
      assert.strictEqual(keyOf(refused), "core.plugins.unknownPlugin")
    }).pipe(Effect.scoped, Effect.provide(makeWorld().app())),
  )
})
