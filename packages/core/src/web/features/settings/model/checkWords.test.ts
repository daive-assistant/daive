import { assert, describe, it } from "@effect/vitest"
import { CHECK_PREFIX_AT_MOST, checkWordsOf, sameCheckWords, toggledKind } from "./checkWords.ts"

describe("checkWordsOf", () => {
  it("keeps each command once, trimmed, its kinds in order", () => {
    assert.deepStrictEqual(
      checkWordsOf([
        { prefix: "  ./ci.sh ", checks: ["lint", "test"] },
        { prefix: "./ci.sh", checks: ["build"] },
        { prefix: "make verify", checks: ["typecheck"] },
      ]),
      [
        { prefix: "./ci.sh", checks: ["test", "lint", "build"] },
        { prefix: "make verify", checks: ["typecheck"] },
      ],
    )
  })

  it("drops a blank row and refuses a half done one", () => {
    assert.deepStrictEqual(checkWordsOf([{ prefix: "  ", checks: [] }]), [])
    assert.strictEqual(checkWordsOf([{ prefix: "./ci.sh", checks: [] }]), null)
    assert.strictEqual(checkWordsOf([{ prefix: " ", checks: ["test"] }]), null)
    assert.strictEqual(
      checkWordsOf([{ prefix: "x".repeat(CHECK_PREFIX_AT_MOST + 1), checks: ["test"] }]),
      null,
    )
  })

  it("removes control and bidi characters from a command", () => {
    assert.deepStrictEqual(checkWordsOf([{ prefix: "./ci\u202e.sh\n", checks: ["test"] }]), [
      { prefix: "./ci.sh", checks: ["test"] },
    ])
  })
})

describe("sameCheckWords and toggledKind", () => {
  it("compares row by row", () => {
    const one = [{ prefix: "./ci.sh", checks: ["test"] as const }]
    assert.isTrue(sameCheckWords(one, [{ prefix: "./ci.sh", checks: ["test"] }]))
    assert.isFalse(sameCheckWords(one, [{ prefix: "./ci.sh", checks: ["lint"] }]))
    assert.isFalse(sameCheckWords(one, []))
  })

  it("ticks and unticks a kind, keeping the order", () => {
    assert.deepStrictEqual(toggledKind(["lint"], "test", true), ["test", "lint"])
    assert.deepStrictEqual(toggledKind(["test", "lint"], "test", false), ["lint"])
  })
})
