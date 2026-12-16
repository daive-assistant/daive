import { WorkspaceId } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { slugOf, workspaceIdOf } from "../../../src/server/workspaces/domain/slug.ts"

const isId = Schema.is(WorkspaceId)

describe("workspace ids", () => {
  it("are slugs of the name: no accent, lower case, dashes", () => {
    assert.strictEqual(slugOf("api"), "api")
    assert.strictEqual(slugOf("Mon API (v2)"), "mon-api-v2")
    assert.strictEqual(slugOf("Été 2026 / Notes"), "ete-2026-notes")
    assert.strictEqual(slugOf("--x--"), "x")
  })

  it("fall back to a word when the name gives nothing", () => {
    assert.strictEqual(slugOf("!!!"), "workspace")
    assert.strictEqual(slugOf(""), "workspace")
  })

  it("are never longer than 40 characters, and always valid", () => {
    for (const name of ["a".repeat(100), `${"b".repeat(39)}-c`, "日本語", "  ", "9lives"]) {
      const id = slugOf(name)
      assert.isAtMost(id.length, 40)
      assert.isTrue(isId(id), id)
    }
  })

  it("never take one already taken", () => {
    assert.strictEqual(workspaceIdOf("api", new Set()), "api")
    assert.strictEqual(workspaceIdOf("api", new Set(["api"])), "api-2")
    assert.strictEqual(workspaceIdOf("API", new Set(["api", "api-2"])), "api-3")
    const long = "x".repeat(40)
    const id = workspaceIdOf(long, new Set([long]))
    assert.strictEqual(id.length, 40)
    assert.isTrue(id.endsWith("-2") && isId(id))
  })
})
