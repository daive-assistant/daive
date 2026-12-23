import { type DaiveEvent, literal, type SpaceTarget } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { changesOf, heardIn, lookOf, newsOf } from "../../../src/server/spaces/domain/news.ts"
import { DAY_MS, newSpace, withStarted } from "../../../src/server/spaces/domain/spacesFile.ts"

const REF = { kind: "forge.request", id: "r1" }

const target = (id: string, stage: string | null, label = `api!${id}`): SpaceTarget => ({
  target: {
    ref: { kind: "forge.request", id },
    label,
    title: `Request ${id}`,
    url: null,
    href: `/requests/${id}`,
    stages: stage === null ? [] : [stage],
  },
  followed: true,
  linkedTo: [],
})

let next = 0
const event = (name: string, at: number, more: Partial<DaiveEvent> = {}): DaiveEvent => ({
  id: `e${next++}`,
  name,
  at,
  source: { owner: name.split(".")[0] ?? "core" },
  data: {},
  trust: "own",
  ...more,
})

const spaceEvent = (name: string, at: number, id: string, stage: string, space = "s1") =>
  event(`core.space.${name}`, at, {
    data: { space, target: { kind: "forge.request", id, label: `api!${id}` }, stage },
  })

const SPACE = {
  id: "s1",
  targets: [target("r1", "review")],
  runs: [],
  labelOf: (name: string) => (name === "gone.kind" ? null : literal(name)),
}

describe("newsOf", () => {
  it("tells the newest first, of its own targets only", () => {
    const news = newsOf(
      [
        event("forge.request.approved", 10, { entity: REF }),
        event("forge.request.approved", 20, { entity: { ...REF, id: "r2" } }),
        spaceEvent("moved", 500_000, "r1", "review"),
        spaceEvent("moved", 600_000, "r1", "review", "another"),
        event("gone.kind", 700_000, { entity: REF }),
      ],
      SPACE,
    )
    assert.deepStrictEqual(
      news.map((one) => [one.name, one.target?.ref.label, one.stage]),
      [
        ["core.space.moved", "api!r1", "review"],
        ["forge.request.approved", "api!r1", null],
      ],
    )
  })

  it("leaves out what the space saw of a target its plugin told of at that moment", () => {
    const news = newsOf(
      [
        event("forge.request.approved", 1_000, { entity: REF }),
        spaceEvent("moved", 2_000, "r1", "ready"),
      ],
      SPACE,
    )
    assert.deepStrictEqual(
      news.map((one) => one.name),
      ["forge.request.approved"],
    )
  })

  it("still tells what left, by the name it had", () => {
    const news = newsOf([spaceEvent("left", 1_000, "r7", "review")], SPACE)
    assert.deepStrictEqual(
      news.map((one) => [one.target?.ref.label, one.target?.href]),
      [["api!r7", null]],
    )
  })
})

describe("changesOf", () => {
  it("compares two looks: arrived, moved, left", () => {
    const before = lookOf([target("r1", "draft"), target("r2", "review"), target("r3", null)])
    const after = lookOf([target("r1", "review"), target("r3", null), target("r4", "draft")])
    assert.deepStrictEqual(
      changesOf(before, after).map((one) => [one.name, one.target.id, one.stage, one.was]),
      [
        ["core.space.moved", "r1", "review", "draft"],
        ["core.space.arrived", "r4", "draft", null],
        ["core.space.left", "r2", "review", null],
      ],
    )
  })
})

describe("heardIn", () => {
  it("names the target of a plugin's event, and says a move once", () => {
    const heard = heardIn(
      [
        event("forge.request.approved", 1, { entity: REF }),
        spaceEvent("moved", 2, "r1", "ready"),
        spaceEvent("arrived", 3, "r5", "draft"),
      ],
      "s1",
      SPACE.targets,
    )
    assert.deepStrictEqual(
      heard.map((one) => [one.name, (one.data.target as { label: string }).label]),
      [
        ["forge.request.approved", "api!r1"],
        ["core.space.arrived", "api!r5"],
      ],
    )
  })
})

describe("withStarted", () => {
  const space = {
    ...newSpace("s1", 0, { name: "Exports", note: "", follows: [], workspace: null }),
    alonePerDay: 2,
  }

  it("counts the runs of a day, and starts none past its cap", () => {
    const one = withStarted(space, 1, 1_000)
    assert.deepStrictEqual(one?.started, [1_000])
    assert.isNull(one === null ? null : withStarted(one, 2, 2_000))
    const two = one === null ? null : withStarted(one, 1, 2_000)
    assert.isNull(two === null ? null : withStarted(two, 1, 3_000))
    // A day later, its first ones are forgotten.
    assert.deepStrictEqual(two === null ? null : withStarted(two, 1, 1_000 + DAY_MS)?.started, [
      2_000,
      1_000 + DAY_MS,
    ])
  })
})
