import { assert, describe, it } from "@effect/vitest"
import { entityKey, entityKindOf, entityRefOf, parseEntityKey } from "./Entity.ts"

describe("an entity's reference", () => {
  it("names its kind whole and its id as text", () => {
    assert.strictEqual(entityKindOf("forge", "merge_request"), "forge.merge_request")
    assert.deepStrictEqual(entityRefOf("forge", "pipeline", 42), {
      kind: "forge.pipeline",
      id: "42",
    })
  })

  it("round-trips through its key, an id may hold colons", () => {
    const ref = entityRefOf("forge", "merge_request", "gid://forge/MergeRequest/7")
    assert.strictEqual(entityKey(ref), "forge.merge_request:gid://forge/MergeRequest/7")
    assert.deepStrictEqual(parseEntityKey(entityKey(ref)), ref)
  })

  it("reads no reference from a key without a kind or without an id", () => {
    assert.strictEqual(parseEntityKey("nokind"), null)
    assert.strictEqual(parseEntityKey(":id"), null)
    assert.strictEqual(parseEntityKey("kind:"), null)
  })
})
