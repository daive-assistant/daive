import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { pluginRpcPath } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, FileSystem, Layer, Logger, References } from "effect"
import { HttpServer } from "effect/http"
import { Home, isolatedUserHome } from "../../../src/server/platform/index.ts"
import { Plugins } from "../../../src/server/plugins/index.ts"
import { accessHeaders, coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { Greeter } from "../../fixtures/plugins/greeter/src/shared/plugin.ts"
import { first, keyOf } from "../../helpers.ts"

/**
 * The test plugins: one with RPCs and a file, one that cannot load, one that needs it, one bare,
 * one whose id is a folder a project keeps for itself, and one whose handle names another id.
 */
const PLUGINS = fileURLToPath(new URL("../../fixtures/plugins", import.meta.url))
/** Every line the app logs, with the plugin its annotations name. */
const logged: Array<{ readonly message: unknown; readonly plugin: unknown }> = []
const Collected = Logger.layer([
  Logger.make(({ message, fiber }) => {
    const annotations = fiber.getRef(References.CurrentLogAnnotations)
    logged.push({ message, plugin: annotations.plugin })
  }),
])

const App = TestApp({
  plugins: ["greeter", "broken", "needs-broken", "quiet", "reserved", "misnamed"].map((id) =>
    join(PLUGINS, id),
  ),
}).pipe(Layer.provide(Collected))

/** The status the test server answers a GET of `path` from the local web UI with. */
const statusOf = (path: string) =>
  Effect.gen(function* () {
    const address = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
    const access = yield* accessHeaders
    const response = yield* Effect.promise(() =>
      fetch(`${address}${path}`, { headers: { origin: address, ...access } }),
    )
    return response.status
  })

layer(App, { excludeTestServices: true })("plugins over WebSocket", (it) => {
  describe("the plugins of the project", () => {
    it.effect("are listed by name, each active, or failed with why", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins())
        assert.deepStrictEqual(
          plugins.map(({ manifest, state, server, web }) => ({
            id: manifest.id,
            state,
            server,
            web,
          })),
          [
            { id: "broken", state: "failed", server: true, web: false },
            { id: "greeter", state: "active", server: true, web: false },
            { id: "misnamed", state: "failed", server: true, web: false },
            { id: "needs-broken", state: "failed", server: false, web: false },
            { id: "quiet", state: "active", server: false, web: false },
            { id: "fixtures", state: "failed", server: true, web: false },
          ],
        )
        const errorOf = (id: string) => plugins.find((one) => one.manifest.id === id)?.error
        // What the plugin's code said, as data: its file, and what it lacks.
        const broken = errorOf("broken")
        assert.isTrue(broken !== null && broken !== undefined && "literal" in broken)
        assert.include(
          broken !== null && broken !== undefined && "literal" in broken ? broken.literal : "",
          "src/server/index.ts has no default export made with defineServerPlugin",
        )
        assert.strictEqual(keyOf(errorOf("needs-broken")), "core.plugins.needsFailed")
        assert.deepStrictEqual(errorOf("needs-broken"), {
          key: "core.plugins.needsFailed",
          params: { needs: "broken" },
        })
        // What the person would write with it would land in the project's seeds: refused first.
        assert.deepStrictEqual(errorOf("fixtures"), {
          key: "core.plugins.authoredReserved",
          params: { id: "fixtures" },
        })
        // Its handle names another plugin: what it reads and serves would be under that name.
        assert.deepStrictEqual(errorOf("misnamed"), {
          key: "core.plugins.sideDeclaredFor",
          params: { side: "server", declared: "misnamd", manifest: "misnamed" },
        })
        assert.isNull(errorOf("greeter"))
        assert.isNull(errorOf("quiet"))
        // The service gives what the RPC gives.
        assert.deepStrictEqual(yield* (yield* Plugins).list, plugins)
      }),
    )
  })

  describe("a loaded plugin", () => {
    it.effect("answers its RPCs on its own WebSocket, with what the core gave it", () =>
      Effect.gen(function* () {
        const greeter = yield* pluginClient(Greeter)
        assert.strictEqual(yield* greeter.Greet({ name: "Ada" }), "Hello, Ada (#1)")
        assert.strictEqual(yield* greeter.Greet({ name: "Grace" }), "Hello, Grace (#2)")
        const about = yield* greeter.About()
        const home = yield* Home
        assert.deepStrictEqual(about, {
          id: "greeter",
          mode: "test",
          dataDirectory: join(home.directory, "data", "greeter"),
          // Under the test's home, never in a project; made only once the plugin writes there.
          authoredDirectory: join(home.directory, "authored", "greeter"),
          // Claude Code's folder too, never the person's.
          claudeDirectory: join(isolatedUserHome(home.directory), ".claude"),
          plugins: ["broken", "greeter", "misnamed", "needs-broken", "quiet", "fixtures"],
        })
        // Its file is in its data folder, as the core keeps its own.
        const fs = yield* FileSystem.FileSystem
        const kept = yield* fs.readFileString(join(about.dataDirectory, "greetings", "count.json"))
        assert.deepStrictEqual(JSON.parse(kept), { version: 1, count: 2 })
        assert.isFalse(yield* fs.exists(about.authoredDirectory))
      }).pipe(Effect.provide(NodeServices.layer)),
    )

    it.effect("has its log lines say they are its own, and the core's say which failed", () =>
      Effect.gen(function* () {
        const greeter = yield* pluginClient(Greeter)
        yield* greeter.Greet({ name: "Linus" })
        const greeted = logged.filter(({ message }) => JSON.stringify(message).includes("Greeted"))
        assert.isAbove(greeted.length, 0)
        assert.isTrue(greeted.every(({ plugin }) => plugin === "greeter"))
        const failed = logged.find(({ message }) =>
          JSON.stringify(message).includes("A plugin could not be loaded"),
        )
        assert.strictEqual(failed?.plugin, "broken")
      }),
    )

    it.effect("is the only one with RPCs: another plugin, or none, is not found", () =>
      Effect.gen(function* () {
        assert.strictEqual(yield* statusOf(pluginRpcPath("nope")), 404)
        // Loaded, but it has no RPCs; failed, it runs nothing.
        assert.strictEqual(yield* statusOf(pluginRpcPath("quiet")), 404)
        assert.strictEqual(yield* statusOf(pluginRpcPath("broken")), 404)
      }),
    )
  })
})
