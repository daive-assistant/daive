import {
  literal,
  type RunSummary,
  type SpaceFollow,
  type SpaceTarget,
  type StageInfo,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { boardOf, EVERYTHING, filtersOf, leadKindOf } from "./board.ts"

const stage = (id: string, block = false): StageInfo => ({
  id,
  label: literal(id),
  tone: "neutral",
  rule: literal(id),
  ...(block ? { block: true } : {}),
})

const KINDS = [
  { kind: "a.issue", stages: [stage("todo"), stage("done")], views: [] },
  {
    kind: "b.change",
    stages: [stage("open"), stage("conflict", true)],
    views: [{ id: "mine", label: literal("Mine") }],
  },
] as unknown as Parameters<typeof boardOf>[1]

const item = (
  kind: string,
  id: string,
  more: {
    readonly stages?: ReadonlyArray<string>
    readonly followed?: boolean
    readonly linkedTo?: SpaceTarget["linkedTo"]
    readonly who?: string
    readonly views?: ReadonlyArray<string>
  } = {},
): SpaceTarget =>
  ({
    target: {
      ref: { kind, id },
      label: id,
      title: `Title of ${id}`,
      stages: more.stages ?? [],
      views: more.views ?? [],
      href: null,
      url: null,
      ...(more.who === undefined ? {} : { who: more.who }),
    },
    followed: more.followed ?? true,
    linkedTo: more.linkedTo ?? [],
  }) as unknown as SpaceTarget

const runOn = (id: string, kind: string, target: string, status = "running") =>
  ({
    id,
    status,
    waitingForMe: false,
    targets: { it: [{ kind, id: target, label: target }] },
    produced: [],
  }) as unknown as RunSummary

const one = item("a.issue", "1", { stages: ["done"] })
const two = item("a.issue", "2", { stages: ["todo"], who: "Ada" })
const change = item("b.change", "c", {
  stages: ["open", "conflict"],
  followed: false,
  linkedTo: [{ key: "a.issue:2", certainty: "sure" as never }],
  who: "Bob",
  views: ["mine"],
})

const board = (
  targets: ReadonlyArray<SpaceTarget>,
  query = EVERYTHING,
  runs: ReadonlyArray<RunSummary> = [],
) => boardOf({ targets, runs, lead: "a.issue" }, KINDS, query)

describe("the list of a space", () => {
  it("groups by stage, in the order the kind declares them", () => {
    expect(board([one, two]).map((group) => group.id)).toEqual(["a.issue:todo", "a.issue:done"])
  })

  it("puts what is linked under what it is linked to, its blocks apart from its stage", () => {
    const [group] = board([two, change])
    const [row] = group?.rows ?? []
    expect(board([two, change])).toHaveLength(1)
    expect(row?.linked.map((under) => under.item.target.label)).toEqual(["c"])
    expect(row?.linked[0]?.stage?.id).toBe("open")
    expect(row?.linked[0]?.blocks.map((block) => block.id)).toEqual(["conflict"])
  })

  it("says that a target only held back is there, once", () => {
    const [group] = board([item("b.change", "c", { stages: ["conflict"] })])
    expect(group?.stage?.id).toBe("conflict")
    expect(group?.rows[0]?.blocks).toEqual([])
  })

  it("never loses a target whose parent does not show", () => {
    expect(board([change]).flatMap((group) => group.rows.map((row) => row.key))).toEqual([
      "b.change:c",
    ])
  })

  it("puts what is linked to a nested one under the same row", () => {
    const deeper = item("a.issue", "3", {
      followed: false,
      linkedTo: [{ key: "b.change:c", certainty: "guessed" }],
    })
    const [group] = board([two, change, deeper])
    expect(group?.rows[0]?.linked.map((under) => [under.key, under.guessed])).toEqual([
      ["b.change:c", false],
      ["a.issue:3", true],
    ])
  })

  it("keeps a row whose linked one matches", () => {
    const found = board([one, two, change], { ...EVERYTHING, text: "bob" })
    expect(found.flatMap((group) => group.rows.map((row) => row.key))).toEqual(["a.issue:2"])
  })

  it("lists one kind alone, each a row", () => {
    const found = board([two, change], { ...EVERYTHING, kind: "b.change" })
    expect(found.flatMap((group) => group.rows.map((row) => row.key))).toEqual(["b.change:c"])
  })

  it("says what works on a row or under it, never what is over", () => {
    const runs = [runOn("r1", "b.change", "c"), runOn("r2", "a.issue", "2", "succeeded")]
    const [group] = board([two, change], EVERYTHING, runs)
    expect(group?.rows[0]?.runs.map((run) => run.id)).toEqual(["r1"])
  })
})

describe("filtersOf", () => {
  it("offers the views the kinds declare and who has nothing, never at zero", () => {
    expect(filtersOf([one, two, change], KINDS).map(({ id, count }) => [id, count])).toEqual([
      ["all", 3],
      ["view:mine", 1],
      ["nobody", 1],
    ])
    expect(filtersOf([two], KINDS).map(({ id }) => id)).toEqual(["all"])
  })
})

describe("leadKindOf", () => {
  it("is the kind followed whole, before one only looked into", () => {
    const group = (kind: string, only: "all" | "linked"): SpaceFollow => ({
      _tag: "Group",
      kind,
      group: "g",
      label: "g",
      only,
    })
    expect(leadKindOf([group("b.change", "linked"), group("a.issue", "all")])).toBe("a.issue")
    expect(leadKindOf([group("b.change", "linked")])).toBe("b.change")
    expect(leadKindOf([])).toBeNull()
  })
})
