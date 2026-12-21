import { describe, expect, it } from "vitest"
import {
  batchesOf,
  parseNameStatus,
  snapshotPathsOf,
} from "../../../src/server/workspaces/domain/snapshot.ts"

describe("snapshotPathsOf", () => {
  it("leaves out a repository inside the checkout, and counts what goes beyond the cap", () => {
    const files = [
      { code: " M", path: "a.ts" },
      { code: "??", path: "nested/" },
      { code: "??", path: "b.ts" },
      { code: " D", path: "c.ts" },
    ]
    expect(snapshotPathsOf(files, 2)).toEqual({ paths: ["a.ts", "b.ts"], beyond: 1 })
  })
})

describe("batchesOf", () => {
  it("cuts a list in pieces", () => {
    expect(batchesOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(batchesOf([], 2)).toEqual([])
  })
})

describe("parseNameStatus", () => {
  it("reads each code as the porcelain one, and drops a halved last record", () => {
    expect(parseNameStatus("A\0new.ts\0M\0a b.ts\0D\0gone.ts\0T\0link\0")).toEqual([
      { path: "new.ts", status: "A " },
      { path: "a b.ts", status: " M" },
      { path: "gone.ts", status: " D" },
      { path: "link", status: " T" },
    ])
    expect(parseNameStatus("M\0a.ts\0A\0cut")).toEqual([{ path: "a.ts", status: " M" }])
  })
})
