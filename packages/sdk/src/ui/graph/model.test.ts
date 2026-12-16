import { describe, expect, it } from "vitest"
import { placeByForce } from "./layout.ts"
import {
  drawnEdges,
  fitView,
  GRAPH_MAX_NODES,
  type GraphEdge,
  type GraphNode,
  isOverCap,
  neighboursOf,
  shownGraph,
  stepToward,
  withinDepth,
  zoomAround,
} from "./model.ts"

const node = (id: string): GraphNode => ({ id, label: id.toUpperCase() })
const edge = (source: string, target: string): GraphEdge => ({ source, target })

// a — b — c — d, and e alone; b — a again the other way.
const NODES = ["a", "b", "c", "d", "e"].map(node)
const EDGES = [edge("a", "b"), edge("b", "c"), edge("c", "d"), edge("b", "a"), edge("c", "c")]

describe("the edges a graph draws", () => {
  it("keeps each pair once, whatever its direction, and none to an unknown node or itself", () => {
    expect(drawnEdges(NODES, [...EDGES, edge("a", "z")])).toEqual([
      edge("a", "b"),
      edge("b", "c"),
      edge("c", "d"),
    ])
  })

  it("gives each node its neighbours, in either direction", () => {
    const neighbours = neighboursOf(drawnEdges(NODES, EDGES))
    expect([...(neighbours.get("b") ?? [])].sort()).toEqual(["a", "c"])
    expect(neighbours.get("e")).toBeUndefined()
  })
})

describe("the neighbours at a depth", () => {
  it("reaches the nodes at most so many links away, the focus included", () => {
    const drawn = drawnEdges(NODES, EDGES)
    expect([...withinDepth(drawn, "a", 0)]).toEqual(["a"])
    expect([...withinDepth(drawn, "a", 1)].sort()).toEqual(["a", "b"])
    expect([...withinDepth(drawn, "a", 2)].sort()).toEqual(["a", "b", "c"])
    expect([...withinDepth(drawn, "b", 1)].sort()).toEqual(["a", "b", "c"])
    expect([...withinDepth(drawn, "e", 3)]).toEqual(["e"])
  })

  it("shows every node without a focus, and those around it with one", () => {
    expect(shownGraph(NODES, EDGES, null, 1).nodes).toHaveLength(5)
    const around = shownGraph(NODES, EDGES, "c", 1)
    expect(around.nodes.map((one) => one.id)).toEqual(["b", "c", "d"])
    expect(around.edges).toEqual([edge("b", "c"), edge("c", "d")])
    // An unknown focus shows the whole graph rather than nothing.
    expect(shownGraph(NODES, EDGES, "z", 1).nodes).toHaveLength(5)
  })
})

describe("the cap", () => {
  it("draws 500 nodes at most", () => {
    expect(GRAPH_MAX_NODES).toBe(500)
    expect(isOverCap(500)).toBe(false)
    expect(isOverCap(501)).toBe(true)
    expect(isOverCap(11, 10)).toBe(true)
  })
})

describe("the keyboard", () => {
  // b in the middle, a on its left, c on its right, d above c, e far below.
  const positions = new Map([
    ["a", { x: -100, y: 0 }],
    ["b", { x: 0, y: 0 }],
    ["c", { x: 100, y: 0 }],
    ["d", { x: 100, y: -100 }],
    ["e", { x: 0, y: 400 }],
  ])
  const neighbours = neighboursOf(drawnEdges(NODES, EDGES))

  it("goes to the neighbour in the arrow's direction", () => {
    expect(stepToward("b", "left", positions, neighbours)).toBe("a")
    expect(stepToward("b", "right", positions, neighbours)).toBe("c")
    expect(stepToward("c", "up", positions, neighbours)).toBe("d")
  })

  it("goes to the nearest node that way when no neighbour lies there, else nowhere", () => {
    expect(stepToward("b", "down", positions, neighbours)).toBe("e")
    expect(stepToward("e", "down", positions, neighbours)).toBeNull()
    expect(stepToward("z", "down", positions, neighbours)).toBeNull()
  })
})

describe("the view", () => {
  it("fits the points in the box, not zoomed in beyond 1.5", () => {
    const view = fitView(
      [
        { x: -100, y: -50 },
        { x: 100, y: 50 },
      ],
      400,
      300,
      0,
    )
    expect(view.scale).toBe(1.5)
    expect(
      fitView(
        [
          { x: -100, y: 0 },
          { x: 100, y: 0 },
        ],
        400,
        300,
        0,
        0,
        1,
      ).scale,
    ).toBe(1)
    expect(view.x).toBe(200)
    expect(view.y).toBe(150)
    const wide = fitView(
      [
        { x: 0, y: 0 },
        { x: 2000, y: 0 },
      ],
      400,
      300,
      0,
    )
    expect(wide.scale).toBe(0.2)
  })

  it("zooms around a point that stays in place", () => {
    const view = { x: 10, y: 20, scale: 1 }
    const zoomed = zoomAround(view, 2, { x: 110, y: 120 })
    expect(zoomed.scale).toBe(2)
    // The world point under (110, 120) was (100, 100); it is still under it.
    expect(zoomed.x + 100 * zoomed.scale).toBe(110)
    expect(zoomed.y + 100 * zoomed.scale).toBe(120)
  })
})

describe("the placement by force", () => {
  it("places every node, the same way each time, a lone node away from the linked ones", () => {
    const shown = shownGraph(NODES, EDGES, null, 1)
    const once = placeByForce(shown.nodes, shown.edges)
    const again = placeByForce(shown.nodes, shown.edges)
    expect([...once.keys()].sort()).toEqual(["a", "b", "c", "d", "e"])
    expect([...once.entries()]).toEqual([...again.entries()])
    for (const at of once.values()) {
      expect(Number.isFinite(at.x) && Number.isFinite(at.y)).toBe(true)
    }
    const distance = (p: string, q: string) => {
      const from = once.get(p)
      const to = once.get(q)
      return from === undefined || to === undefined ? 0 : Math.hypot(from.x - to.x, from.y - to.y)
    }
    expect(distance("a", "b")).toBeLessThan(distance("a", "e"))
    expect(distance("c", "d")).toBeLessThan(distance("d", "e"))
  })
})
