import dagre from "@dagrejs/dagre"
import { Circle } from "lucide-react"
import { describe, expect, it, vi } from "vitest"
import {
  CARD_WIDTH,
  cardHeight,
  DROP_DISTANCE,
  detourOf,
  dropEdgeAt,
  edgePoints,
  exitTop,
  FRAME_HEADER,
  FRAME_PADDING,
  frameBoxes,
  freeSpot,
  homeViewport,
  INPUT_TOP,
  layout,
  matchingItems,
  positionsOf,
  spotAfter,
  wholeViewport,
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

  it("does not call dagre when every card has its position", () => {
    const spy = vi.spyOn(dagre, "layout")
    const placed = [
      node("a", ["next"], { position: { x: 0, y: 0 } }),
      node("b", ["next"], { position: { x: 400, y: 0 } }),
    ]
    positionsOf(placed, [edge("a", "b")])
    expect(spy).not.toHaveBeenCalled()
    positionsOf([...placed, node("c")], [edge("a", "b"), edge("b", "c")])
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })
})

describe("the frames", () => {
  const nodes = [
    node("a", ["next"], { position: { x: 0, y: 0 } }),
    node("b", ["next"], { position: { x: 400, y: 0 } }),
    node("c", ["yes", "no"], { position: { x: 800, y: 100 } }),
  ]
  const positions = positionsOf(nodes, [])

  it("goes around its cards, its label above them", () => {
    const boxes = frameBoxes([{ id: "loop", label: "Repeat", nodes: ["b", "c"] }], nodes, positions)
    expect(boxes.loop).toEqual({
      x: 400 - FRAME_PADDING,
      y: -FRAME_PADDING - FRAME_HEADER,
      width: 800 + CARD_WIDTH - 400 + 2 * FRAME_PADDING,
      height: 100 + cardHeight(nodes[2] ?? node("c")) + 2 * FRAME_PADDING + FRAME_HEADER,
    })
  })

  it("holds the frames inside it, with their room", () => {
    const boxes = frameBoxes(
      [
        { id: "inner", label: "Repeat", nodes: ["c"] },
        { id: "outer", label: "Each", nodes: ["b", "c"] },
      ],
      nodes,
      positions,
    )
    const inner = boxes.inner
    const outer = boxes.outer
    if (inner === undefined || outer === undefined) throw new Error("no box")
    expect(outer.x).toBe(400 - FRAME_PADDING)
    expect(outer.x + outer.width).toBe(inner.x + inner.width + FRAME_PADDING)
    expect(outer.y + outer.height).toBe(inner.y + inner.height + FRAME_PADDING)
    expect(inner.y).toBeGreaterThan(outer.y)
  })

  it("is where the page laid it out, when it says so", () => {
    const box = { x: 1, y: 2, width: 300, height: 400 }
    const frame = { id: "loop", label: "Repeat", nodes: ["b"], box }
    expect(frameBoxes([frame], nodes, positions).loop).toEqual(box)
  })

  it("has no box when none of its cards is there", () => {
    expect(frameBoxes([{ id: "gone", label: "Gone", nodes: ["x"] }], nodes, positions)).toEqual({})
  })
})

describe("moving a card onto a line", () => {
  const nodes = [
    node("a", ["next"], { position: { x: 0, y: 0 } }),
    node("b", ["next"], { position: { x: 400, y: 0 } }),
    node("c", ["next"], { position: { x: 800, y: 0 } }),
    node("d", ["next"], { position: { x: 400, y: 300 } }),
  ]
  const positions = positionsOf(nodes, [])
  const insertable = (from: string, to: string) => ({ ...edge(from, to), insert: true })

  it("follows the curve from the exit to the input", () => {
    const points = edgePoints(nodes, positions, edge("a", "b"))
    expect(points[0]).toEqual({ x: CARD_WIDTH, y: INPUT_TOP })
    expect(points.at(-1)).toEqual({ x: 400, y: INPUT_TOP })
  })

  it("finds the line that takes a card under the pointer", () => {
    const edges = [insertable("a", "b"), insertable("b", "c")]
    const middle = { x: (CARD_WIDTH + 400) / 2, y: INPUT_TOP + DROP_DISTANCE / 2 }
    expect(dropEdgeAt(nodes, edges, positions, "d", middle)?.id).toBe("a-next-b")
    expect(dropEdgeAt(nodes, edges, positions, "d", { x: 200, y: 250 })).toBeNull()
  })

  it("passes at the height the page gave, before any other way", () => {
    expect(detourOf(nodes, positions, { ...edge("a", "c"), route: 250 })).toBe(250)
    expect(detourOf(nodes, positions, { ...edge("a", "b"), route: 250 })).toBe(250)
  })

  it("never a line that takes no card, nor one into or out of the card itself", () => {
    const middle = { x: (CARD_WIDTH + 400) / 2, y: INPUT_TOP }
    expect(dropEdgeAt(nodes, [edge("a", "b")], positions, "d", middle)).toBeNull()
    expect(dropEdgeAt(nodes, [insertable("a", "b")], positions, "b", middle)).toBeNull()
    expect(dropEdgeAt(nodes, [insertable("a", "b")], positions, "a", middle)).toBeNull()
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

describe("the whole graph", () => {
  const nodes = [node("a"), node("b")]
  const positions = { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } }
  const canvas = { width: 1000, height: 800, left: 200 }

  it("shows its frames too, beside what covers the left of the canvas", () => {
    const frame = { x: -100, y: -100, width: 2000, height: 400 }
    const view = wholeViewport(nodes, positions, [frame], canvas)
    expect(frame.x * view.zoom + view.x).toBeCloseTo(248)
    expect((frame.x + frame.width) * view.zoom + view.x).toBeCloseTo(952)
  })

  it("is never drawn larger than life", () => {
    expect(wholeViewport([node("a")], positions, [], canvas).zoom).toBe(1)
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
