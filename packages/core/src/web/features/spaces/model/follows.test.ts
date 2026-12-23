import { literal, type SpaceFollow, type Text } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  followedSo,
  foundIn,
  nameOf,
  sectionsOf,
  sectionWith,
  withFollow,
  withoutFollow,
} from "./follows.ts"

const words = (text: Text) => ("literal" in text ? text.literal : text.key)

const SECTIONS = sectionsOf(
  [
    {
      kind: "a.issue",
      plugin: "a",
      plural: literal("Issues"),
      groups: {
        label: literal("Project"),
        plural: literal("Projects"),
        items: [
          { id: "p", label: "Exports" },
          { id: "q", label: "Billing" },
          {
            id: "view:1",
            label: "Late exports",
            as: literal("Saved view"),
            note: literal("Copied"),
          },
        ],
      },
      views: [{ id: "mine", label: literal("Assigned to me") }],
    },
    { kind: "b.change", plugin: "b", plural: literal("Changes"), views: [] },
    {
      kind: "workspace",
      plugin: "core",
      plural: literal("Workspaces"),
      views: [{ id: "all", label: literal("All") }],
    },
  ] as unknown as Parameters<typeof sectionsOf>[0],
  words,
)

const exports_: SpaceFollow = {
  _tag: "Group",
  kind: "a.issue",
  group: "p",
  label: "Exports",
  only: "all",
}
const gone: SpaceFollow = { ...exports_, kind: "z.old", group: "x", label: "Old" }
const labels = (sections: ReturnType<typeof foundIn>) =>
  sections.map(({ offers, left }) => [offers.map((one) => one.label), left])

describe("what a space may follow", () => {
  it("offers groups by sort, then the kind's own views, and nothing of the core's kinds", () => {
    expect(
      SECTIONS.map(({ key, several, note, offers }) => [
        key,
        several,
        note,
        offers.map((one) => one.key),
      ]),
    ).toEqual([
      ["a.issue:group", literal("Projects"), null, ["group:a.issue:p", "group:a.issue:q"]],
      [
        `a.issue:${JSON.stringify(literal("Saved view"))}`,
        literal("Saved view"),
        literal("Copied"),
        ["group:a.issue:view:1"],
      ],
      ["a.issue:view", null, null, ["view:a.issue:mine"]],
    ])
  })

  it("finds by every word typed, without what is followed already, and counts the rest", () => {
    expect(labels(foundIn(SECTIONS, "", [], 1))).toEqual([
      [["Exports"], 1],
      [["Late exports"], 0],
      [["Assigned to me"], 0],
    ])
    expect(labels(foundIn(SECTIONS, "EXPORTS late", [], 5))).toEqual([[["Late exports"], 0]])
    expect(labels(foundIn(SECTIONS, "exports", [exports_], 5))).toEqual([[["Late exports"], 0]])
    expect(foundIn(SECTIONS, "nothing like it", [], 5)).toEqual([])
  })

  it("knows the sort of what is followed, and none of what no plugin offers any more", () => {
    expect(sectionWith(SECTIONS, "group:a.issue:view:1")?.one).toEqual(literal("Saved view"))
    expect(sectionWith(SECTIONS, "group:z.old:x")).toBeUndefined()
  })
})

describe("what a space follows", () => {
  it("takes a thing once, and lets it go", () => {
    expect(withFollow([exports_], { ...exports_, only: "linked" })).toEqual([exports_])
    expect(withoutFollow([gone, exports_], "group:z.old:x")).toEqual([exports_])
  })

  it("follows a group the other way without moving it", () => {
    expect(followedSo([exports_, gone], "group:a.issue:p", "linked")).toEqual([
      { ...exports_, only: "linked" },
      gone,
    ])
  })

  it("takes the name of the first thing it follows, unless I give one", () => {
    expect(nameOf({ name: "", follows: [gone] })).toBe("Old")
    expect(nameOf({ name: " Mine ", follows: [gone] })).toBe("Mine")
    expect(nameOf({ name: "", follows: [] })).toBe("")
  })
})
