import { assert, describe, it } from "@effect/vitest"
import { canonicalJson, fingerprint } from "./fingerprint.ts"

describe("fingerprint", () => {
  it("does not depend on the order of keys", () => {
    assert.strictEqual(
      fingerprint({ a: 1, b: { c: [1, "x"], d: null } }),
      fingerprint({ b: { d: null, c: [1, "x"] }, a: 1 }),
    )
    assert.strictEqual(canonicalJson({ b: 1, a: [true, null] }), '{"a":[true,null],"b":1}')
  })

  it("tells different values apart", () => {
    const seen = new Set(
      [null, 0, "0", [0], { a: 0 }, { a: "0" }, "é", "e", [1, 2], [2, 1]].map(fingerprint),
    )
    assert.strictEqual(seen.size, 10)
  })

  it("is 16 hex characters, stable across runs", () => {
    assert.match(fingerprint({ any: "value" }), /^[0-9a-f]{16}$/)
    // FNV-1a 32 of "null" with the standard offset, then the second lane.
    assert.strictEqual(fingerprint(null).slice(0, 8), "77074ba4")
    assert.strictEqual(fingerprint("✓ 😀"), fingerprint("✓ 😀"))
  })
})
