import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { MANIFEST_FILE, PLUGIN_ENTRIES } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, FileSystem, Result } from "effect"
import { distinctSources, entriesOf, exportedEntries, sourceAt } from "../../src/project/index.ts"
import { coreClient, TestApp } from "../../src/testing/index.ts"
import { first } from "../helpers.ts"

/** One plugin, `wanderer`, in a folder that is not named after it: `any-folder`. */
const WANDERER = fileURLToPath(new URL("../fixtures/renamed/any-folder", import.meta.url))

/** Two folders, `first` and `second`, whose manifests both say `twin`. */
const TWINS = fileURLToPath(new URL("../fixtures/twins", import.meta.url))

/**
 * One plugin, `parcel`, laid out as an installed package: its `package.json` names its server
 * side under `lib/` through an object of conditions; `./web` names a file that is not there, and
 * the `src/messages.ts` the convention would find is named by no export.
 */
const PARCEL = fileURLToPath(new URL("../fixtures/packaged/parcel", import.meta.url))

describe("the source of a plugin", () => {
  it.effect("names a plugin by its manifest's id, whatever its folder is called", () =>
    Effect.gen(function* () {
      const source = yield* sourceAt(WANDERER, "local")
      assert.strictEqual(source.id, "wanderer")
      assert.strictEqual(source.directory, WANDERER)
      assert.strictEqual(source.manifest.name, "Wanderer")
      assert.deepStrictEqual(source.options, {})
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("is refused for a folder that is no plugin, and for a manifest it cannot read", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sources-" })
      const none = yield* Effect.flip(sourceAt(folder, "local"))
      assert.strictEqual(none._tag, "PluginManifestRefused")
      assert.include(none.message, `${folder} holds no ${MANIFEST_FILE}`)
      yield* fs.writeFileString(join(folder, MANIFEST_FILE), '{ "id": "Not An Id" }')
      const broken = yield* Effect.flip(sourceAt(folder, "local"))
      assert.strictEqual(broken._tag, "PluginManifestRefused")
      assert.include(broken.message, `The ${MANIFEST_FILE} of ${folder} is not a manifest`)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.effect("are refused when two declare one id, naming both", () =>
    Effect.gen(function* () {
      const sources = [
        yield* sourceAt(join(TWINS, "first"), "local"),
        yield* sourceAt(join(TWINS, "second"), "local"),
      ]
      const refused = yield* Effect.flip(distinctSources(sources))
      assert.strictEqual(refused._tag, "DuplicatePluginId")
      assert.strictEqual(refused.id, "twin")
      assert.deepStrictEqual(refused.directories, [join(TWINS, "first"), join(TWINS, "second")])
      assert.include(refused.message, join(TWINS, "first"))
      assert.include(refused.message, join(TWINS, "second"))
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("stop the app from starting on two that declare one id", () =>
    Effect.gen(function* () {
      const app = TestApp({ plugins: [join(TWINS, "first"), join(TWINS, "second")] })
      const exit = yield* Effect.exit(Effect.provide(Effect.void, app))
      assert.isTrue(exit._tag === "Failure")
      assert.include(String(exit), join(TWINS, "second"))
    }),
  )
})

describe("the entries a package's exports name", () => {
  it("are the file of each part: a string, or the default, else the import, of conditions", () => {
    assert.deepStrictEqual(
      exportedEntries({
        "./shared": "./src/shared/index.ts",
        "./server": "./dist/server/index.js",
        "./web": { types: "./dist/web/index.d.ts", default: "./dist/web/index.js" },
        "./messages": { import: "./dist/messages.js" },
      }),
      Result.succeed({
        server: "./dist/server/index.js",
        web: "./dist/web/index.js",
        messages: "./dist/messages.js",
      }),
    )
  })

  it("are none when the exports name no subpath", () => {
    assert.deepStrictEqual(exportedEntries("./index.js"), Result.succeed({}))
    assert.deepStrictEqual(exportedEntries({ import: "./index.js" }), Result.succeed({}))
    assert.deepStrictEqual(exportedEntries({ ".": "./index.js" }), Result.succeed({}))
  })

  it.each([
    ["an array of fallbacks", ["./a.js", "./b.js"]],
    ["conditions inside conditions", { default: { node: "./a.js" } }],
    ["conditions with neither default nor import", { require: "./a.cjs" }],
    ["null", null],
    ["a number", 3],
    ["a file outside the package", "../elsewhere/index.js"],
    ["a file that climbs out of the package", "./../elsewhere/index.js"],
    ["a package", "effect"],
  ])("are refused on %s, with the subpath", (_, value) => {
    assert.deepStrictEqual(
      exportedEntries({ "./server": "./a.js", "./messages": value }),
      Result.fail("./messages"),
    )
  })
})

describe("the entries of a plugin source", () => {
  it.effect("are read from its package.json's exports, each only if its file exists", () =>
    Effect.gen(function* () {
      const source = yield* sourceAt(PARCEL, "local")
      assert.strictEqual(source.packageName, "daive-fixture-parcel")
      assert.strictEqual(source.version, "0.0.0")
      assert.deepStrictEqual(source.entries, { server: join(PARCEL, "lib", "main.ts") })
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("are where the convention puts them for a folder with no package.json", () =>
    Effect.gen(function* () {
      const source = yield* sourceAt(WANDERER, "local")
      assert.deepStrictEqual(source.entries, { server: join(WANDERER, PLUGIN_ENTRIES.server) })
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("are where the convention puts them when its package.json has no exports", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-entries-" })
      yield* fs.writeFileString(join(folder, "package.json"), '{ "name": "local", "main": "x.js" }')
      yield* fs.makeDirectory(join(folder, "src", "web"), { recursive: true })
      yield* fs.writeFileString(join(folder, PLUGIN_ENTRIES.web), "export default {}\n")
      yield* fs.writeFileString(join(folder, PLUGIN_ENTRIES.messages), "export default []\n")
      assert.deepStrictEqual(yield* entriesOf("local", folder), {
        web: join(folder, PLUGIN_ENTRIES.web),
        messages: join(folder, PLUGIN_ENTRIES.messages),
      })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.effect("refuse the plugin, by its name, when an export is in a form Daive does not read", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-entries-" })
      const folder = join(root, "odd")
      yield* fs.makeDirectory(join(folder, "src", "server"), { recursive: true })
      yield* fs.copyFile(join(WANDERER, MANIFEST_FILE), join(folder, MANIFEST_FILE))
      yield* fs.writeFileString(join(folder, PLUGIN_ENTRIES.server), "export default {}\n")
      yield* fs.writeFileString(
        join(folder, "package.json"),
        JSON.stringify({ exports: { "./server": ["./src/server/index.ts"] } }),
      )
      const refused = yield* Effect.flip(entriesOf("wanderer", folder))
      assert.strictEqual(refused._tag, "PluginEntriesRefused")
      assert.include(refused.message, '"wanderer"')
      assert.include(refused.message, folder)
      assert.include(refused.message, '"./server"')
      // Its source is refused the same way: it is no plugin Daive can run.
      assert.strictEqual((yield* Effect.flip(sourceAt(folder, "local"))).message, refused.message)

      yield* fs.writeFileString(join(folder, "package.json"), "{ not json")
      const unread = yield* Effect.flip(entriesOf("wanderer", folder))
      assert.include(unread.message, '"wanderer"')
      assert.include(unread.message, "package.json")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("a plugin whose package.json says where its parts are", () => {
  layer(TestApp({ plugins: [PARCEL] }), { excludeTestServices: true })("in the app", (it) => {
    it.effect("loads its server side from there, and has no web side whose file is missing", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins())
        assert.deepStrictEqual(
          plugins.map(({ manifest, state, server, web, error }) => ({
            id: manifest.id,
            state,
            server,
            web,
            error,
          })),
          [{ id: "parcel", state: "active", server: true, web: false, error: null }],
        )
      }),
    )
  })
})

describe("a plugin whose folder is not named after its id", () => {
  layer(TestApp({ plugins: [WANDERER] }), { excludeTestServices: true })("in the app", (it) => {
    it.effect("loads, under its manifest's id", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugins = yield* first(client.WatchPlugins())
        assert.deepStrictEqual(
          plugins.map(({ manifest, state, server, error }) => ({
            id: manifest.id,
            state,
            server,
            error,
          })),
          [{ id: "wanderer", state: "active", server: true, error: null }],
        )
      }),
    )
  })
})
