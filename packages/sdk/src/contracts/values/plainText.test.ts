import { assert, describe, it } from "@effect/vitest"
import { plainLine } from "./plainText.ts"

describe("plainLine", () => {
  it("keeps one line: whitespace and line ends folded, trimmed", () => {
    assert.strictEqual(plainLine("  pnpm\ttest\n --filter   api \r\n"), "pnpm test --filter api")
  })

  it("removes ANSI codes, controls and bidi characters", () => {
    assert.strictEqual(plainLine("\u001b[31mred\u001b[0m text"), "red text")
    assert.strictEqual(plainLine("\u001b]8;;https://x.test\u0007link\u001b]8;;\u0007"), "link")
    assert.strictEqual(plainLine("a\u0000b\u0007c\u007fd"), "abcd")
    assert.strictEqual(plainLine("file\u202Egnp.exe"), "filegnp.exe")
    assert.strictEqual(plainLine("\u2066x\u2069"), "x")
  })

  it("cuts to `max` characters with an ellipsis, never inside a surrogate pair", () => {
    assert.strictEqual(plainLine("abcdef", 6), "abcdef")
    assert.strictEqual(plainLine("abcdef", 4), "abc…")
    assert.strictEqual(plainLine("ab cdef", 4), "ab…")
    assert.strictEqual(plainLine("😀😀😀", 2), "😀…")
    assert.strictEqual(plainLine("abc", 0), "")
  })
})
