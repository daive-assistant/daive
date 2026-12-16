import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force"
import type { GraphEdge, GraphNode, XY } from "./model.ts"

interface Body extends SimulationNodeDatum {
  readonly id: string
}

/** How far apart linked nodes sit, and the room a node takes. */
export const LINK_DISTANCE = 100
export const NODE_RADIUS = 10

/** A seeded random source: the same graph is placed the same way every time. */
const seeded = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

/**
 * Where each node sits, placed by force once, at once: linked nodes pull together, every node
 * pushes the others away, and a light pull keeps the islands near the middle, lighter sideways: a
 * screen is wider than it is tall, and labels run sideways. The nodes without a link sit in rows
 * under the others, spaced by their labels: pushed away by every node, they would rest at the far
 * edge and shrink the rest of the graph to fit them in. Deterministic (a
 * seeded simulation from d3-force's spiral start), so a graph drawn again does not move.
 * `previous` starts the nodes already placed where they were, so that a graph that grows moves less.
 */
export const placeByForce = (
  nodes: ReadonlyArray<GraphNode>,
  edges: ReadonlyArray<GraphEdge>,
  previous: ReadonlyMap<string, XY> = new Map(),
): ReadonlyMap<string, XY> => {
  const linked = new Set(edges.flatMap((edge) => [edge.source, edge.target]))
  const lone = nodes.filter((node) => !linked.has(node.id))
  if (lone.length === nodes.length || lone.length === 0) return simulate(nodes, edges, previous)
  const placed = new Map(
    simulate(
      nodes.filter((node) => linked.has(node.id)),
      edges,
      previous,
    ),
  )
  const xs = [...placed.values()].map((at) => at.x)
  const left = Math.min(...xs)
  const width = Math.max(Math.max(...xs) - left, LONE_ROW_MIN)
  let x = 0
  let y = Math.max(...[...placed.values()].map((at) => at.y)) + LINK_DISTANCE
  let row: Array<{ readonly id: string; readonly x: number }> = []
  const flush = () => {
    // Each row is centred under the graph.
    const shift = left + (width - x) / 2
    for (const one of row) placed.set(one.id, { x: one.x + shift, y })
    row = []
    x = 0
    y += LINK_DISTANCE * 0.8
  }
  for (const node of lone) {
    const room = Math.max(LONE_MIN_ROOM, node.label.length * LABEL_CHAR)
    if (x > 0 && x + room > width) flush()
    row.push({ id: node.id, x: x + room / 2 })
    x += room
  }
  flush()
  return placed
}

/**
 * A link's length: longer around a node with many links, so that the labels of its neighbours,
 * on a circle around it, have room side by side.
 */
const distanceOf = (link: SimulationLinkDatum<Body>, degree: ReadonlyMap<string, number>) => {
  const idOf = (end: SimulationLinkDatum<Body>["source"]) =>
    typeof end === "object" ? end.id : String(end)
  const most = Math.max(degree.get(idOf(link.source)) ?? 1, degree.get(idOf(link.target)) ?? 1)
  return Math.min(LINK_DISTANCE * 2.6, LINK_DISTANCE + HUB_STRETCH * (most - 1))
}
const HUB_STRETCH = 8

/** The nodes without a link: a row is at least this wide, a node takes its label's width. */
const LONE_ROW_MIN = 480
const LONE_MIN_ROOM = 120
/** The width of a character of a label (11 px text), with a gap. */
const LABEL_CHAR = 7

const simulate = (
  nodes: ReadonlyArray<GraphNode>,
  edges: ReadonlyArray<GraphEdge>,
  previous: ReadonlyMap<string, XY>,
): ReadonlyMap<string, XY> => {
  const bodies: Array<Body> = nodes.map((node) => {
    const at = previous.get(node.id)
    return at === undefined ? { id: node.id } : { id: node.id, x: at.x, y: at.y }
  })
  const links: Array<SimulationLinkDatum<Body>> = edges.map((edge) => ({
    source: edge.source,
    target: edge.target,
  }))
  const degree = new Map<string, number>()
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1)
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1)
  }
  const simulation = forceSimulation(bodies)
    .randomSource(seeded(nodes.length))
    .force(
      "link",
      forceLink<Body, SimulationLinkDatum<Body>>(links)
        .id((body) => body.id)
        .distance((link) => distanceOf(link, degree)),
    )
    .force("charge", forceManyBody<Body>().strength(-400).distanceMax(700))
    .force("collide", forceCollide<Body>(NODE_RADIUS * 4.5))
    .force("x", forceX<Body>(0).strength(0.012))
    .force("y", forceY<Body>(0).strength(0.05))
    .stop()
  const ticks = Math.ceil(Math.log(simulation.alphaMin()) / Math.log(1 - simulation.alphaDecay()))
  simulation.tick(ticks)
  const placed = new Map<string, XY>()
  for (const body of bodies) placed.set(body.id, { x: body.x ?? 0, y: body.y ?? 0 })
  return placed
}
