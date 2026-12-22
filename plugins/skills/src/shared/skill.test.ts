import { describe, expect, it } from "vitest"
import { draftOriginOf, MINE, placeOfOrigin, skillPath } from "./skill.ts"

describe("a draft's origin", () => {
  it("keeps the place it was begun for and its starting point", () => {
    expect(draftOriginOf(MINE, null)).toBe("mine")
    expect(draftOriginOf({ _tag: "Workspace", workspace: "api" }, "review")).toBe(
      "w:api start:review",
    )
  })

  it("gives them back, mine when the origin says none", () => {
    const api = { _tag: "Workspace", workspace: "api" } as const
    for (const [place, start] of [
      [MINE, null],
      [api, null],
      [MINE, "review"],
      [api, "review"],
    ] as const) {
      expect(placeOfOrigin(draftOriginOf(place, start))).toEqual({ place, start })
    }
    expect(placeOfOrigin(null)).toEqual({ place: MINE, start: null })
    expect(placeOfOrigin("w:")).toEqual({ place: MINE, start: null })
  })
})

describe("the page of a skill", () => {
  it("says its place and its folder, what an address holds apart escaped", () => {
    expect(skillPath(MINE, "synced/my notes")).toBe("/mine/synced/my%20notes")
    expect(skillPath({ _tag: "Workspace", workspace: "api" }, "review")).toBe("/w/api/review")
    expect(skillPath({ _tag: "Plugin", plugin: "tools@market" }, "x?y")).toBe(
      "/plugin/tools%40market/x%3Fy",
    )
  })
})
