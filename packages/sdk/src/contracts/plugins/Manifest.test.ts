import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit } from "effect"
import {
  categoryOf,
  decodeManifest,
  FALLBACK_CATEGORY,
  NAV_CATEGORIES,
  PLUGIN_READS,
} from "./Manifest.ts"

const manifest = (extra: Record<string, unknown>) =>
  JSON.stringify({ id: "weather", name: "Weather", description: "The weather.", ...extra })

describe("a plugin's manifest", () => {
  it("goes under the fallback category without one", () => {
    const decoded = Effect.runSync(decodeManifest(manifest({})))
    assert.isUndefined(decoded.category)
    assert.strictEqual(categoryOf(decoded), FALLBACK_CATEGORY)
  })

  it("says its category, one of the core's", () => {
    const decoded = Effect.runSync(decodeManifest(manifest({ category: "contributing" })))
    assert.strictEqual(categoryOf(decoded), "contributing")
    assert.include(NAV_CATEGORIES, decoded.category)
  })

  it("refuses a category the core does not have", () => {
    assert.isTrue(Exit.isFailure(Effect.runSyncExit(decodeManifest(manifest({ category: "x" })))))
  })

  it("describes itself in one string", () => {
    const refused = manifest({ description: { en: "The weather." } })
    assert.isTrue(Exit.isFailure(Effect.runSyncExit(decodeManifest(refused))))
  })

  it("may say it is experimental, with a boolean", () => {
    assert.isTrue(Effect.runSync(decodeManifest(manifest({ experimental: true }))).experimental)
    const refused = manifest({ experimental: "yes" })
    assert.isTrue(Exit.isFailure(Effect.runSyncExit(decodeManifest(refused))))
  })

  it("may list the action kinds it registers, by local name", () => {
    const decoded = Effect.runSync(decodeManifest(manifest({ actionKinds: ["agent"] })))
    assert.deepStrictEqual(decoded.actionKinds, ["agent"])
    assert.isUndefined(Effect.runSync(decodeManifest(manifest({}))).actionKinds)
    for (const actionKinds of [["weather.agent"], ["Agent"], "agent"]) {
      const refused = manifest({ actionKinds })
      assert.isTrue(
        Exit.isFailure(Effect.runSyncExit(decodeManifest(refused))),
        String(actionKinds),
      )
    }
  })

  it("refuses the ids of the core's catalogs, and an id that is not lower case", () => {
    for (const id of ["core", "components", "Weather", "w"]) {
      assert.isTrue(Exit.isFailure(Effect.runSyncExit(decodeManifest(manifest({ id })))), id)
    }
  })

  it("may say what it reads beyond the rest, from the core's list", () => {
    const decoded = Effect.runSync(decodeManifest(manifest({ reads: ["sessionEdits"] })))
    assert.deepStrictEqual(decoded.reads, ["sessionEdits"])
    const both = Effect.runSync(decodeManifest(manifest({ reads: [...PLUGIN_READS] })))
    assert.deepStrictEqual(both.reads, ["sessionEdits", "conversations"])
    assert.isUndefined(Effect.runSync(decodeManifest(manifest({}))).reads)
    for (const reads of [["conversation"], "sessionEdits", [true]]) {
      assert.isTrue(Exit.isFailure(Effect.runSyncExit(decodeManifest(manifest({ reads })))))
    }
  })
})
