import {
  literal,
  type SpaceFollow,
  type TargetKindInfo,
  type TargetRef,
  type TargetSnapshot,
  targetKey,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  askedOf,
  membersOf,
  statesOf,
  suggestedOf,
  workspacesOf,
} from "../../../src/server/spaces/domain/members.ts"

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

const VIEW: SpaceFollow = { _tag: "View", kind: "tracker.issue", view: "late", label: "Late" }

const at = (target: TargetSnapshot, workspace: string): TargetSnapshot => ({
  ...target,
  workspace: { _tag: "Found", workspace },
})

const kindInfo = (kind: string, more: Partial<TargetKindInfo>): TargetKindInfo => ({
  kind,
  plugin: kind.split(".")[0] ?? "",
  label: literal(kind),
  plural: literal(kind),
  fields: [],
  stages: [],
  hasBranch: false,
  parses: false,
  events: [],
  views: [],
  ...more,
})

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

describe("a view", () => {
  it("brings what it lists, once with what a project brings too, and counts it", () => {
    const { targets, brought } = membersOf(
      [PROJECT, VIEW],
      published([
        { ...issue("E-1", "exports"), views: ["late"] },
        issue("E-2", "exports"),
        { ...issue("E-3", null), views: ["late", "mine"] },
        { ...issue("E-4", null), views: ["mine"] },
      ]),
    )
    assert.deepStrictEqual(
      targets.map((one) => one.target.label),
      ["E-1", "E-2", "E-3"],
    )
    assert.deepStrictEqual(
      [...brought],
      [
        ["group:tracker.issue:exports", 2],
        ["view:tracker.issue:late", 2],
      ],
    )
  })

  it("is gone when its kind no longer offers it, not when its plugin is away", () => {
    const gone = (kinds: ReadonlyArray<TargetKindInfo>, brought = new Map<string, number>()) =>
      statesOf([VIEW, PROJECT], brought, kinds).map((one) => one.gone)
    const view = { id: "late", label: literal("Too late"), stages: [] }
    const groups = (id: string) => ({
      label: literal("Project"),
      plural: literal("Projects"),
      items: [{ id, label: id }],
    })
    assert.deepStrictEqual(gone([]), [false, false])
    // Renamed, it is still there.
    assert.deepStrictEqual(
      gone([kindInfo("tracker.issue", { views: [view], groups: groups("exports") })]),
      [false, false],
    )
    assert.deepStrictEqual(gone([kindInfo("tracker.issue", { groups: groups("other") })]), [
      true,
      true,
    ])
  })
})

describe("workspacesOf", () => {
  it("reads where the targets and the runs are, the most common first", () => {
    const run = (workspace: string | null) => ({
      placement: { workspace, checkout: { _tag: "Main" as const }, branch: null, path: null },
    })
    assert.deepStrictEqual(
      workspacesOf(
        [issue("E-1", null), at(issue("E-2", null), "web"), at(issue("E-3", null), "api")],
        // One that needs no workspace is in none.
        [run("api"), run(null), run(null)] as never,
      ),
      ["api", "web"],
    )
  })
})

describe("suggestedOf", () => {
  const forge = kindInfo("forge.request", {
    groups: {
      label: literal("Repository"),
      plural: literal("Repositories"),
      items: [
        { id: "api", label: "team/api" },
        { id: "web", label: "team/web" },
        { id: "far", label: "team/far" },
      ],
    },
  })
  const held = published(
    [
      at(issue("E-1", "exports"), "api"),
      at(request("r1", "api"), "api"),
      at(request("r2", "api"), "api"),
      request("r3", "web"),
      at(request("r4", "far"), "far"),
    ],
    [[ref("tracker.issue", "E-1"), ref("forge.request", "r3"), "certain"]],
  )
  const suggested = (follows: ReadonlyArray<SpaceFollow>) =>
    suggestedOf(follows, membersOf(follows, held), held, [forge]).map((one) => one.label)

  it("names the repositories of the places it touches and of what is linked to it", () => {
    assert.deepStrictEqual(suggested([PROJECT]), ["team/api", "team/web"])
  })

  it("names nothing for an empty space, nor of a kind it follows already", () => {
    assert.deepStrictEqual(suggested([]), [])
    assert.deepStrictEqual(
      suggested([PROJECT, { ...PROJECT, kind: "forge.request", group: "api", only: "linked" }]),
      [],
    )
  })
})

describe("askedOf", () => {
  it("gathers what every space follows of each kind, in a steady order", () => {
    assert.deepStrictEqual(
      [
        ...askedOf([
          { follows: [PROJECT, VIEW], linked: [ref("forge.request", "r2")] },
          {
            follows: [PROJECT, { _tag: "Target", ref: ref("forge.request", "r1"), label: "api!1" }],
            linked: [ref("forge.request", "r1")],
          },
        ]),
      ],
      [
        ["tracker.issue", { groups: ["exports"], views: ["late"], targets: [] }],
        [
          "forge.request",
          {
            groups: [],
            views: [],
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
