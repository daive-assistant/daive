import type { SpaceFollow } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { groupKeys, NEW_SPACE, nameOf, optionsOf, withGroups } from "./follows.ts"

const OPTIONS = optionsOf([
  {
    kind: "a.issue",
    plural: literal("Issues"),
    groups: { label: literal("Project"), items: [{ id: "p", label: "Exports" }] },
  },
  {
    kind: "b.change",
    plural: literal("Changes"),
    groups: { label: literal("Repo"), items: [{ id: "r", label: "team/api" }] },
  },
] as unknown as Parameters<typeof optionsOf>[0])

const gone: SpaceFollow = {
  _tag: "Group",
  kind: "z.old",
  group: "x",
  label: "Old",
  only: "all",
}

describe("what a space follows", () => {
  it("offers each group with what it brings", () => {
    expect(OPTIONS.map(({ label, what }) => [label, what])).toEqual([
      ["Exports", literal("Issues")],
      ["team/api", literal("Changes")],
    ])
  })

  it("adds the groups picked, and moves one followed the other way", () => {
    const all = withGroups([], "all", ["group:a.issue:p", "group:b.change:r"], OPTIONS)
    expect(groupKeys(all, "all")).toEqual(["group:a.issue:p", "group:b.change:r"])
    const moved = withGroups(all, "linked", ["group:b.change:r"], OPTIONS)
    expect(groupKeys(moved, "all")).toEqual(["group:a.issue:p"])
    expect(groupKeys(moved, "linked")).toEqual(["group:b.change:r"])
  })

  it("keeps a group no plugin offers any more, until I drop it", () => {
    expect(withGroups([gone], "all", ["group:z.old:x", "group:a.issue:p"], OPTIONS)).toHaveLength(2)
    expect(withGroups([gone], "all", [], OPTIONS)).toEqual([])
  })

  it("takes the name of the first thing it follows, unless I give one", () => {
    expect(nameOf({ ...NEW_SPACE, follows: [gone] })).toBe("Old")
    expect(nameOf({ ...NEW_SPACE, name: " Mine ", follows: [gone] })).toBe("Mine")
    expect(nameOf(NEW_SPACE)).toBe("")
  })
})
