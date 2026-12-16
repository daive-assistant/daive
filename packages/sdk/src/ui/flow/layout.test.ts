import { Circle } from "lucide-react"
import { describe, expect, it } from "vitest"
import {
  CARD_WIDTH,
  cardHeight,
  detourOf,
  exitTop,
  freeSpot,
  homeViewport,
  INPUT_TOP,
  layout,
  matchingItems,
  positionsOf,
  spotAfter,
} from "./layout.ts"
import type { FlowEdge, FlowNode } from "./model.ts"

const node = (id: string, exits: ReadonlyArray<string> = ["next"], more: Partial<FlowNode> = {}) =>
  ({
    id,
    icon: Circle,
    tint: "zinc",
    label: id,
    exits: exits.map((exit) => ({ id: exit })),
    hasInput: true,
    ...more,
  }) satisfies FlowNode

const edge = (source: string, target: string, exit = "next"): FlowEdge => ({
  id: `${source}-${exit}-${target}`,
  source,
  exit,
  target,
})

describe("the geometry of a card", () => {
  it("adds a row per exit when there are several", () => {
    expect(cardHeight({ exits: [] })).toBe(66)
    expect(cardHeight({ exits: [{ id: "a" }] })).toBe(66)
    expect(cardHeight({ exits: [{ id: "a" }, { id: "b" }] })).toBe(66 + 1 + 8 + 48)
    expect(exitTop({ exits: [{ id: "a" }] }, 0)).toBe(INPUT_TOP)
    expect(exitTop({ exits: [{ id: "a" }, { id: "b" }] }, 1)).toBe(1 + 64 + 1 + 4 + 24 + 12)
  })
})

describe("the layout", () => {
  it("goes left to right in the order of the connections", () => {
    const nodes = [node("a"), node("b"), node("c")]
    const at = layout(nodes, [edge("a", "b"), edge("b", "c")])
    expect(at.a?.x).toBeLessThan(at.b?.x ?? 0)
    expect(at.b?.x).toBeLessThan(at.c?.x ?? 0)
  })

  it("keeps the positions I gave, all of them, else lays everything out", () => {
    const placed = [node("a", ["next"], { position: { x: 5, y: 6 } })]
    expect(positionsOf(placed, [])).toEqual({ a: { x: 5, y: 6 } })
    const mixed = [node("a", ["next"], { position: { x: 5, y: 6 } }), node("b")]
    expect(positionsOf(mixed, [edge("a", "b")]).a).toEqual({ x: 5, y: 6 })
  })
})

describe("the detours", () => {
  it("draws a plain curve when nothing is in the way, passes below for a back edge", () => {
    const nodes = [
      node("a", ["next"], { position: { x: 0, y: 0 } }),
      node("b", ["next"], { position: { x: CARD_WIDTH + 80, y: 0 } }),
    ]
    const positions = positionsOf(nodes, [])
    expect(detourOf(nodes, positions, edge("a", "b"))).toBeUndefined()
    expect(detourOf(nodes, positions, edge("b", "a"))).toBe(66 + 28)
  })

  it("goes around a card in the way", () => {
    const nodes = [
      node("a", ["next"], { position: { x: 0, y: 0 } }),
      node("m", ["next"], { position: { x: 400, y: 0 } }),
      node("b", ["next"], { position: { x: 800, y: 0 } }),
    ]
    const detour = detourOf(nodes, positionsOf(nodes, []), edge("a", "b"))
    expect(detour).toBeDefined()
  })
})

describe("adding a card", () => {
  it("goes on the right of the exit, lower down when taken", () => {
    const nodes = [node("a", ["next"], { position: { x: 0, y: 0 } })]
    const positions = positionsOf(nodes, [])
    const spot = spotAfter(nodes, positions, { source: "a", exit: "next" })
    expect(spot).toEqual({ x: CARD_WIDTH + 80, y: 0 })
    const crowded = [...nodes, node("b", ["next"], { position: spot })]
    const free = freeSpot(crowded, positionsOf(crowded, []), spot)
    expect(free.y).toBeGreaterThan(spot.y)
  })
})

describe("the first view", () => {
  it("shows a small graph whole", () => {
    const nodes = [node("a", ["next"], { position: { x: 0, y: 0 } })]
    const view = homeViewport(
      nodes,
      positionsOf(nodes, []),
      { width: 1000, height: 800, left: 0 },
      [],
    )
    expect(view.zoom).toBe(1)
  })
})

describe("finding an item", () => {
  const items = [
    { type: "end", label: "End", description: "Finishes", group: "End" },
    { type: "form", label: "Form", description: "Write a résumé", group: "With me" },
  ]
  it("folds accents and case, and falls back on the description", () => {
    expect(matchingItems(items, "END").map((one) => one.type)).toEqual(["end"])
    expect(matchingItems(items, "resume").map((one) => one.type)).toEqual(["form"])
    expect(matchingItems(items, "").map((one) => one.type)).toEqual(["end", "form"])
  })
})
