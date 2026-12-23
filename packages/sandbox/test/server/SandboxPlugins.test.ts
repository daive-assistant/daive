import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PluginLoader, type PluginSource } from "@daive/core/composition"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { exportedSandboxEntry, loadSandboxPlugins } from "../../src/server/index.ts"

describe("exportedSandboxEntry", () => {
  it("reads the sandbox entry a package exports, as a file or one object of conditions", () => {
    assert.strictEqual(
      exportedSandboxEntry({ "./sandbox": "./src/sandbox/index.ts" }),
      "./src/sandbox/index.ts",
    )
    assert.strictEqual(
      exportedSandboxEntry({ "./sandbox": { default: "./dist/sandbox.js" } }),
      "./dist/sandbox.js",
    )
    assert.strictEqual(
      exportedSandboxEntry({ "./sandbox": { import: "./dist/sandbox.js" } }),
      "./dist/sandbox.js",
    )
  })

  it("says when there is none, and refuses one that is not a file of the package", () => {
    assert.isUndefined(exportedSandboxEntry({ "./server": "./src/server/index.ts" }))
    assert.isUndefined(exportedSandboxEntry("./index.js"))
    assert.isNull(exportedSandboxEntry({ "./sandbox": "../elsewhere.ts" }))
    assert.isNull(exportedSandboxEntry({ "./sandbox": "./a/../../b.ts" }))
    assert.isNull(exportedSandboxEntry({ "./sandbox": ["./a.ts"] }))
  })
})

describe("loadSandboxPlugins", () => {
  /** A plugin `id` whose sandbox entry exports `exported`, as a loader would give it. */
  const load = (id: string, exported: unknown) => {
    const directory = mkdtempSync(join(tmpdir(), "daive-sandbox-entry-"))
    mkdirSync(join(directory, "src", "sandbox"), { recursive: true })
    writeFileSync(join(directory, "src", "sandbox", "index.ts"), "export default {}\n")
    const source = { id, directory, manifest: { id, uses: ["relay"] } } as unknown as PluginSource
    return loadSandboxPlugins([source]).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(
            PluginLoader,
            PluginLoader.of({
              load: () => Effect.succeed(exported),
              renew: null,
              renews: () => false,
            }),
          ),
          NodeServices.layer,
        ),
      ),
    )
  }

  it.effect("loads an entry declared for the plugin its manifest names", () =>
    Effect.gen(function* () {
      const loaded = yield* load("greeter", { id: "greeter", cues: [] })
      assert.deepStrictEqual(
        loaded.map((one) => [one.id, one.entry.id]),
        [["greeter", "greeter"]],
      )
      assert.deepStrictEqual(loaded[0]?.after, ["relay"])
    }),
  )

  it.effect("refuses an entry declared for another id, and says both", () =>
    Effect.gen(function* () {
      const failed = yield* Effect.flip(load("greeter", { id: "greter" }))
      assert.strictEqual(
        failed.message,
        "The plugin greeter cannot start: its sandbox side is declared for greter; its manifest says greeter.",
      )
    }),
  )
})
