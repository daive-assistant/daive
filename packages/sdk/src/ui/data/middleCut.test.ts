import { assert, describe, it } from "@effect/vitest"
import { middleCut, tailOf } from "./middleCut.ts"

const PATH = "/private/var/folders/tk/T/daive-sandbox-F2fGzT/settings.json"

describe("tailOf", () => {
  it("keeps the last segment, or the last two", () => {
    assert.strictEqual(PATH.slice(PATH.length - tailOf(PATH, undefined)), "/settings.json")
    assert.strictEqual(
      PATH.slice(PATH.length - tailOf(PATH, undefined, 2)),
      "/daive-sandbox-F2fGzT/settings.json",
    )
  })

  it("keeps the given count, and never more than the text", () => {
    assert.strictEqual(tailOf("abc", 10), 3)
    assert.strictEqual(tailOf("abcdef", 2), 2)
    assert.strictEqual(tailOf("name", undefined, 2), 4)
  })
})

describe("middleCut", () => {
  const within = (max: number) => (shown: string) => shown.length <= max

  it("leaves a text that fits whole", () => {
    assert.strictEqual(middleCut(PATH, 14, within(100)), PATH)
  })

  it("cuts the middle in one run, the end whole, as much of the start as fits", () => {
    const shown = middleCut(PATH, 35, within(45))
    assert.strictEqual(shown, "/private/…/daive-sandbox-F2fGzT/settings.json")
    assert.strictEqual(shown.length, 45)
  })

  it("cuts into the end when even the end does not fit", () => {
    assert.strictEqual(middleCut(PATH, 35, within(10)), "…ings.json")
  })
})
