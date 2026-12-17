import { assert, describe, it } from "@effect/vitest"
import { isDaivePage } from "./Run.ts"

describe("isDaivePage", () => {
  it("takes a path of Daive", () => {
    assert.isTrue(isDaivePage("/p/notes/today?folder=%2Fcode%2Fapi"))
    assert.isTrue(isDaivePage("/runs/r1"))
  })

  it("never a URL, another host, nor a path that hides one", () => {
    for (const path of [
      "https://example.invalid",
      "//example.invalid/p",
      "p/vscode",
      "/\\example.invalid",
      "/p\nx",
      `/p${"a".repeat(2000)}`,
      "",
    ]) {
      assert.isFalse(isDaivePage(path), path)
    }
  })
})
