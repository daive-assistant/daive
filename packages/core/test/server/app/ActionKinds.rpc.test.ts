import { join } from "node:path"
import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { FIXTURE_PLUGINS, first } from "../../helpers.ts"

/** One plugin that declares and registers `probe`, one that declares it too, one that registers an undeclared kind. */
const App = TestApp({
  plugins: ["kind-owner", "kind-twin", "kind-undeclared"].map((id) => join(FIXTURE_PLUGINS, id)),
})

// Real sockets and timers: run on the live clock instead of TestClock.
layer(App, { excludeTestServices: true })("the action kinds of a plugin", (it) => {
  describe("declared in its manifest", () => {
    it.effect("is registered by the plugin that declares it, and by it alone", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins())
        const said = (id: string) => {
          const error = plugins.find((one) => one.manifest.id === id)?.error
          return error !== null && error !== undefined && "literal" in error ? error.literal : ""
        }
        const state = (id: string) => plugins.find((one) => one.manifest.id === id)?.state
        assert.strictEqual(state("kind-owner"), "active")
        // A second plugin declaring the same kind is refused, with who holds it.
        assert.strictEqual(state("kind-twin"), "failed")
        assert.include(said("kind-twin"), "declared by kind-twin and by kind-owner")
        // A kind registered without being declared is refused, with where to declare it.
        assert.strictEqual(state("kind-undeclared"), "failed")
        assert.include(said("kind-undeclared"), '"actionKinds" of its daive-plugin.json')

        const catalog = yield* first(client.WatchCatalog(), (one) =>
          one.actionKinds.some((kind) => kind.kind === "probe"),
        )
        assert.deepStrictEqual(
          catalog.actionKinds
            .filter((kind) => kind.kind === "probe" || kind.kind === "ghost")
            .map((kind) => [kind.kind, kind.plugin]),
          [["probe", "kind-owner"]],
        )
      }),
    )
  })
})
