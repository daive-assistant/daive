import type { SpaceFollow, TargetRef, TargetSnapshot } from "@daive/sdk/contracts"
import { targetKey } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { askedOf, membersOf } from "../../../src/server/spaces/domain/members.ts"

const issue = (id: string, project: string | null): TargetSnapshot => ({
  ref: { kind: "tracker.issue", id },
  label: id,
  title: `Issue ${id}`,
  url: null,
  href: null,
  stages: ["started"],
  groups: project === null ? [] : [project],
  name: id,
  branch: null,
  values: {},
  workspace: { _tag: "Pick", options: [], linked: [] },
  readAt: 0,
})

const request = (id: string, repository: string): TargetSnapshot => ({
  ...issue(id, repository),
  ref: { kind: "forge.request", id },
})

const PROJECT: SpaceFollow = {
  _tag: "Group",
  kind: "tracker.issue",
  group: "exports",
  label: "Exports",
  only: "all",
}

const published = (
  targets: ReadonlyArray<TargetSnapshot>,
  links: ReadonlyArray<readonly [TargetRef, TargetRef, "certain" | "guessed"]> = [],
) => ({
  targets: new Map(
    ["tracker.issue", "forge.request"].map((kind) => [
      kind,
      targets.filter((one) => one.ref.kind === kind),
    ]),
  ),
  linksOf: (ref: TargetRef) =>
    links.flatMap(([from, to, certainty]) => {
      const link = { relation: "tracker.attachment", certainty }
      if (targetKey(from) === targetKey(ref)) return [{ link, other: to }]
      return targetKey(to) === targetKey(ref) ? [{ link, other: from }] : []
    }),
})

const ref = (kind: string, id: string): TargetRef => ({ kind, id })

describe("membersOf", () => {
  it("holds a project's issues, and what is linked to them from another kind", () => {
    const { targets, linked } = membersOf(
      [PROJECT],
      published(
        [
          issue("E-1", "exports"),
          issue("E-2", "exports"),
          issue("E-3", null),
          request("r1", "api"),
          request("r2", "api"),
        ],
        [
          [ref("tracker.issue", "E-1"), ref("forge.request", "r1"), "guessed"],
          [ref("tracker.issue", "E-1"), ref("forge.request", "r1"), "certain"],
          // An issue that blocks another brings nothing in, nor a place.
          [ref("tracker.issue", "E-2"), ref("tracker.issue", "E-3"), "certain"],
          [ref("tracker.issue", "E-2"), ref("workspace", "w1"), "certain"],
        ],
      ),
    )
    assert.deepStrictEqual(
      targets.map((one) => [one.target.label, one.followed, one.linkedTo]),
      [
        ["E-1", true, []],
        ["E-2", true, []],
        ["r1", false, [{ key: "tracker.issue:E-1", certainty: "certain" }]],
      ],
    )
    // Asked for as long as it is linked: published or not.
    assert.deepStrictEqual(linked, [ref("forge.request", "r1")])
  })

  it("shows what I follow by name before it is read, and asks for what is linked for sure", () => {
    const { targets, linked } = membersOf(
      [PROJECT, { _tag: "Target", ref: ref("forge.request", "r9"), label: "api!9" }],
      published(
        [issue("E-1", "exports")],
        [
          [ref("tracker.issue", "E-1"), ref("forge.request", "r1"), "certain"],
          [ref("tracker.issue", "E-1"), ref("forge.request", "r2"), "guessed"],
        ],
      ),
    )
    assert.deepStrictEqual(
      targets.map((one) => one.target.label),
      ["api!9", "E-1"],
    )
    assert.deepStrictEqual(
      linked.map((one) => one.id),
      ["r1"],
    )
  })

  it("brings nothing by itself from a group followed for its links only", () => {
    const { targets } = membersOf(
      [PROJECT, { ...PROJECT, kind: "forge.request", group: "api", only: "linked" }],
      published(
        [issue("E-1", "exports"), request("r1", "api"), request("r2", "api")],
        [[ref("tracker.issue", "E-1"), ref("forge.request", "r1"), "guessed"]],
      ),
    )
    assert.deepStrictEqual(
      targets.map((one) => one.target.label),
      ["E-1", "r1"],
    )
  })
})

describe("askedOf", () => {
  it("gathers what every space follows of each kind, in a steady order", () => {
    assert.deepStrictEqual(
      [
        ...askedOf([
          { follows: [PROJECT], linked: [ref("forge.request", "r2")] },
          {
            follows: [PROJECT, { _tag: "Target", ref: ref("forge.request", "r1"), label: "api!1" }],
            linked: [ref("forge.request", "r1")],
          },
        ]),
      ],
      [
        ["tracker.issue", { groups: ["exports"], targets: [] }],
        [
          "forge.request",
          {
            groups: [],
            targets: [
              { id: "r1", label: "api!1" },
              { id: "r2", label: null },
            ],
          },
        ],
      ],
    )
  })
})
