import { describe, expect, it } from "vitest"
import type { TargetKindInfo, TargetSnapshot, ViewPage } from "../contracts/index.ts"
import { countedLabel, frameModel, matchesFilter } from "./targetList.ts"

const target = (id: string, stages: ReadonlyArray<string>, title = id): TargetSnapshot => ({
  ref: { kind: "acme.item", id },
  label: `acme#${id}`,
  title,
  url: null,
  href: null,
  stages,
  name: id,
  branch: null,
  values: {},
  workspace: { _tag: "Nowhere", reason: { literal: "none" } },
  readAt: 0,
})

const kind: TargetKindInfo = {
  kind: "acme.item",
  plugin: "acme",
  label: { literal: "Item" },
  plural: { literal: "Items" },
  fields: [],
  stages: [
    {
      id: "broken",
      label: { literal: "Broken" },
      rule: { literal: "It fails" },
      tone: "danger",
      empty: { literal: "Nothing broken." },
    },
    {
      id: "ready",
      label: { literal: "Ready" },
      rule: { literal: "It passes" },
      tone: "ok",
    },
  ],
  hasBranch: false,
  parses: true,
  events: [],
  views: [
    { id: "mine", label: { literal: "Mine" }, stages: ["broken", "ready"] },
    { id: "others", label: { literal: "Others" }, stages: ["ready"] },
  ],
}

const pages: ReadonlyArray<ViewPage> = [
  {
    kind: "acme.item",
    view: "mine",
    items: [
      target("1", ["broken"], "Fix login"),
      target("2", ["ready"]),
      target("3", ["ready", "broken"]),
    ],
    total: 812,
    readAt: 0,
  },
  { kind: "acme.item", view: "others", items: [target("4", ["ready"])], total: null, readAt: 0 },
]

describe("frameModel", () => {
  it("gives each view a row with All and its stages, each with its count", () => {
    const model = frameModel({ kind, pages, view: "mine", stage: null, filter: "" })
    expect(model.groups.map(({ id, all }) => [id, all])).toEqual([
      ["mine", 3],
      ["others", 1],
    ])
    expect(model.view).toBe("mine")
    const [mine] = model.groups
    expect(mine?.stages.map(({ id, count, tone }) => [id, count, tone])).toEqual([
      ["broken", 2, "danger"],
      ["ready", 2, "success"],
    ])
    expect(mine?.stages[0]?.empty).toEqual({ literal: "Nothing broken." })
    expect(model.rows.length).toBe(3)
    expect([model.loaded, model.total, model.matching]).toEqual([3, 812, null])
  })

  it("keeps the rows of the stage, and falls back to every stage for an unknown one", () => {
    const broken = frameModel({ kind, pages, view: "mine", stage: "broken", filter: "" })
    expect(broken.rows.map(({ ref }) => ref.id)).toEqual(["1", "3"])
    expect(broken.rule).toEqual({ literal: "It fails" })
    expect(broken.empty).toEqual({ literal: "Nothing broken." })
    const unknown = frameModel({ kind, pages, view: "mine", stage: "gone", filter: "" })
    expect(unknown.stage).toBeNull()
    expect(unknown.rows.length).toBe(3)
  })

  it("shows in a view the person made only the stages its rows are at, and the chosen one", () => {
    const custom: TargetKindInfo = {
      ...kind,
      views: [
        ...kind.views,
        { id: "made", label: { literal: "Made" }, stages: ["broken", "ready"], custom: true },
      ],
    }
    const withMade = [
      ...pages,
      { kind: "acme.item", view: "made", items: [target("5", ["ready"])], total: null, readAt: 0 },
    ]
    const stagesOf = (stage: string | null) =>
      frameModel({ kind: custom, pages: withMade, view: "made", stage, filter: "" })
        .groups.find((group) => group.id === "made")
        ?.stages.map((one) => one.id)
    expect(stagesOf(null)).toEqual(["ready"])
    expect(stagesOf("broken")).toEqual(["broken", "ready"])
  })

  it("takes the first view when the one asked for is not there", () => {
    expect(frameModel({ kind, pages, view: "nope", stage: null, filter: "" }).view).toBe("mine")
  })

  it("narrows by the text filter, counts the tabs after it, and says how many it leaves", () => {
    const model = frameModel({ kind, pages, view: "mine", stage: "broken", filter: "LOGIN" })
    expect(model.rows.map(({ ref }) => ref.id)).toEqual(["1"])
    expect([model.loaded, model.total, model.matching]).toEqual([2, null, 1])
    expect(model.groups[0]?.all).toBe(1)
    expect(model.groups[0]?.stages.map(({ count }) => count)).toEqual([1, 0])
  })

  it("narrows by the plugin's rule and its controls when it gives them", () => {
    const model = frameModel({
      kind,
      pages,
      view: "mine",
      stage: null,
      filter: "3",
      matches: (one, filter) => one.ref.id === filter,
    })
    expect(model.rows.map(({ ref }) => ref.id)).toEqual(["3"])
    expect([model.loaded, model.total, model.matching]).toEqual([3, null, 1])
    const kept = frameModel({
      kind,
      pages,
      view: "mine",
      stage: null,
      filter: "",
      keep: (one) => one.ref.id !== "2",
      narrowed: true,
    })
    expect(kept.rows.map(({ ref }) => ref.id)).toEqual(["1", "3"])
    expect([kept.loaded, kept.matching]).toEqual([3, 2])
  })

  it("narrows every view by a filter the person made, and ignores one the kind no longer has", () => {
    const filtered: ReadonlyArray<ViewPage> = pages.map((page) => ({
      ...page,
      items: page.items.map((item) =>
        item.ref.id === "1" || item.ref.id === "4" ? { ...item, filters: ["f1"] } : item,
      ),
    }))
    const withFilters = { ...kind, filters: [{ id: "f1", label: { literal: "Mine to fix" } }] }
    const model = frameModel({
      kind: withFilters,
      pages: filtered,
      view: "mine",
      stage: null,
      filter: "",
      customFilter: "f1",
    })
    expect(model.customFilter).toBe("f1")
    expect(model.rows.map(({ ref }) => ref.id)).toEqual(["1"])
    expect([model.loaded, model.total, model.matching]).toEqual([3, null, 1])
    expect(model.groups.map(({ all }) => all)).toEqual([1, 1])
    expect(model.groups[0]?.stages.map(({ count }) => count)).toEqual([1, 0])
    const gone = frameModel({
      kind,
      pages: filtered,
      view: "mine",
      stage: null,
      filter: "",
      customFilter: "f1",
    })
    expect(gone.customFilter).toBeNull()
    expect(gone.rows).toHaveLength(3)
  })

  it("draws blocks as filters of the stage, not as tabs, so that the tabs add up", () => {
    const blocking: TargetKindInfo = {
      ...kind,
      stages: kind.stages.map((one) => (one.id === "broken" ? { ...one, block: true } : one)),
    }
    const model = frameModel({ kind: blocking, pages, view: "mine", stage: "ready", filter: "" })
    expect(model.groups[0]?.stages.map(({ id }) => id)).toEqual(["ready"])
    expect(model.blocks.map(({ id, count }) => [id, count])).toEqual([["broken", 1]])
    const narrowed = frameModel({
      kind: blocking,
      pages,
      view: "mine",
      stage: "ready",
      block: "broken",
      filter: "",
    })
    expect(narrowed.rows.map(({ ref }) => ref.id)).toEqual(["3"])
    expect([narrowed.block, narrowed.matching]).toEqual(["broken", 1])
    // A block is no stage: asked for as one, every stage shows.
    expect(
      frameModel({ kind: blocking, pages, view: "mine", stage: "broken", filter: "" }).stage,
    ).toBeNull()
  })

  it("makes each block a place of its view in the views' column, counted in the whole view", () => {
    const blocking: TargetKindInfo = {
      ...kind,
      stages: kind.stages.map((one) => (one.id === "broken" ? { ...one, block: true } : one)),
    }
    const base = { kind: blocking, pages, view: "mine", filter: "", blocksIn: "view" } as const
    const model = frameModel({ ...base, stage: "ready" })
    // Whatever the stage, the block counts every row of its view that has it.
    expect(model.groups[0]?.blocks.map(({ id, count }) => [id, count])).toEqual([["broken", 2]])
    expect(model.blocks.map(({ id, count }) => [id, count])).toEqual([["broken", 2]])
    const placed = frameModel({ ...base, stage: "ready", block: "broken" })
    // The block shown: every stage, its rows, its rule; no filter is said to narrow them.
    expect(placed.stage).toBeNull()
    expect(placed.rows.map(({ ref }) => ref.id)).toEqual(["1", "3"])
    expect([placed.loaded, placed.matching, placed.total]).toEqual([2, null, null])
    expect(placed.rule).toEqual({ literal: "It fails" })
    expect(placed.empty).toEqual({ literal: "Nothing broken." })
    // The other places keep their counts: the block is beside them, not over them.
    expect(placed.groups[0]?.all).toBe(3)
    expect(placed.groups[0]?.stages.map(({ id, count }) => [id, count])).toEqual([["ready", 2]])
    // A text filter on top is one.
    const texted = frameModel({ ...base, stage: null, block: "broken", filter: "login" })
    expect([texted.rows.map(({ ref }) => ref.id), texted.matching]).toEqual([["1"], 1])
  })

  it("takes the plugin's icons and finer tones", () => {
    const Icon = () => null
    const model = frameModel({
      kind,
      looks: { ready: { icon: Icon, tone: "info" } },
      pages,
      view: "mine",
      stage: null,
      filter: "",
    })
    const ready = model.groups[0]?.stages.find((one) => one.id === "ready")
    expect([ready?.icon, ready?.tone]).toEqual([Icon, "info"])
  })

  it("shows the stages its rows carry when the kind is not known yet", () => {
    const model = frameModel({ kind: null, pages, view: "mine", stage: null, filter: "" })
    expect(model.groups[0]?.stages.map(({ id, label }) => [id, label])).toEqual([
      ["broken", { literal: "broken" }],
      ["ready", { literal: "ready" }],
    ])
    expect(model.groups[0]?.label).toEqual({ literal: "mine" })
  })

  it("is empty without pages", () => {
    const model = frameModel({ kind, pages: [], view: "mine", stage: null, filter: "" })
    expect([model.view, model.groups.length, model.rows.length]).toEqual([null, 0, 0])
  })
})

describe("matchesFilter", () => {
  it("needs every word, folded, in the reference, the title or the name", () => {
    const item = target("42", [], "Corriger la redirection")
    expect(matchesFilter(item, "acme#42 redirection")).toBe(true)
    expect(matchesFilter(item, "REDIRECTION corriger")).toBe(true)
    expect(matchesFilter(item, "login")).toBe(false)
    expect(matchesFilter(item, "  ")).toBe(true)
  })
})

describe("countedLabel", () => {
  it("gives a label that takes a count the tab's, and keeps any other", () => {
    expect(countedLabel({ key: "acme.stage.ready", params: { count: 1 } }, 3)).toEqual({
      key: "acme.stage.ready",
      params: { count: 3 },
    })
    expect(countedLabel({ key: "acme.stage.broken" }, 3)).toEqual({ key: "acme.stage.broken" })
    expect(countedLabel({ literal: "Ready" }, 3)).toEqual({ literal: "Ready" })
  })

  it("is what the frame shows on each stage tab", () => {
    const counted: TargetKindInfo = {
      ...kind,
      stages: kind.stages.map((stage) =>
        stage.id === "ready"
          ? { ...stage, label: { key: "acme.ready", params: { count: 1 } } }
          : stage,
      ),
    }
    const model = frameModel({ kind: counted, pages, view: "mine", stage: null, filter: "" })
    expect(model.groups[0]?.stages.find((stage) => stage.id === "ready")?.label).toEqual({
      key: "acme.ready",
      params: { count: 2 },
    })
  })
})
