import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, textKeyOf, until } from "@daive/sandbox/testing"
import { valuesOf } from "@daive/sdk/plugin"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import { KnowledgePlugin } from "../src/shared/index.ts"

vi.setConfig({ testTimeout: 60_000 })

const PROJECT = fileURLToPath(new URL("./fixtures/alone", import.meta.url))

/** Where Claude writes without asking: nowhere until I say so, and nobody says it for me. */
describe("writing without asking", () => {
  it("is off until I list my own address, in a setting that is mine alone", () => {
    const field = KnowledgePlugin.settings.writesAlone.field
    // The core refuses this type to a project (`fixedMineAlone`) and to Dave (`isDaveField`).
    assert.strictEqual(field.type, "origins")
    assert.deepStrictEqual(valuesOf(KnowledgePlugin.settings, {}).writesAlone, [])
  })

  it.live("cannot be turned on by a project: the plugin does not load", () =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const plugins = yield* until(core.WatchPlugins(), (all) =>
        all.some(({ manifest, state }) => manifest.id === "knowledge" && state === "failed"),
      )
      const error = plugins.find(({ manifest }) => manifest.id === "knowledge")?.error
      assert.strictEqual(error == null ? null : textKeyOf(error), "core.settings.fixedMineAlone")
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT })), Effect.scoped),
  )
})
