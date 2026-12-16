import { assert, describe, it } from "@effect/vitest"
import { isBinaryPatch, parseNumstat } from "../../../src/server/workspaces/domain/numstat.ts"

describe("parseNumstat", () => {
  it("reads the counts of each file, and a binary one as null", () => {
    const counts = parseNumstat("3\t1\tsrc/a.ts\0-\t-\tlogo.png\0" + "0\t2\twith\ttab.md\0")
    assert.deepStrictEqual(
      [...counts],
      [
        ["src/a.ts", { additions: 3, deletions: 1 }],
        ["logo.png", null],
        ["with\ttab.md", { additions: 0, deletions: 2 }],
      ],
    )
  })

  it("drops the record a cut output halved", () => {
    assert.deepStrictEqual([...parseNumstat("1\t0\ta\0" + "2\t0\tb").keys()], ["a"])
  })
})

describe("isBinaryPatch", () => {
  it("knows git's binary diff", () => {
    assert.isTrue(isBinaryPatch("diff --git a/x b/x\nBinary files a/x and b/x differ\n"))
    assert.isFalse(isBinaryPatch("@@ -1 +1 @@\n-a\n+b\n"))
  })
})
