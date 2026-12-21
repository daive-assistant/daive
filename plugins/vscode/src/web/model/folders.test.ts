import { describe, expect, it } from "vitest"
import { foldersOf } from "./folders.ts"

const FOLDERS = [
  { name: "web", path: "/r/web" },
  { name: "api", path: "/r/api" },
  { name: "rapid", path: "/r/rapid" },
]

describe("foldersOf", () => {
  it("offers nothing under two letters", () => {
    expect(foldersOf(FOLDERS, "a")).toEqual([])
    expect(foldersOf(FOLDERS, " ")).toEqual([])
  })

  it("offers the folders whose name holds the query, those that start with it first", () => {
    expect(foldersOf(FOLDERS, "AP").map((folder) => folder.name)).toEqual(["api", "rapid"])
  })

  it("offers none when no name holds it", () => {
    expect(foldersOf(FOLDERS, "zz")).toEqual([])
  })
})
