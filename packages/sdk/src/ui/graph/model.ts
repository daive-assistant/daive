import type { LucideIcon, Tint, Tone } from "../types.ts"

/**
 * A graph of things linked to each other, read without direction (a note and the notes it cites):
 * the pure part of `GraphCanvas`, what it draws and how the keyboard moves in it.
 */

/** A node's shape: what kind of thing it is, told by a shape and not by its tint alone. */
export type GraphShape = "circle" | "square" | "diamond" | "triangle" | "hexagon"

export interface GraphNode {
  readonly id: string
  readonly label: string
  readonly shape?: GraphShape | undefined
  readonly tint?: Tint | undefined
  /** A thing that does not exist yet (a link to nothing): drawn dashed. Say it in `description`. */
  readonly dashed?: boolean | undefined
  /** A mark beside the node (written after outside text…), with its words. */
  readonly mark?: GraphMark | undefined
  /** What the node is beyond its label, for screen readers and its tooltip: "to create". */
  readonly description?: string | undefined
}

export interface GraphMark {
  readonly icon: LucideIcon
  readonly label: string
  readonly tone?: Tone | undefined
}

/** Two nodes linked, in either direction: drawn once. */
export interface GraphEdge {
  readonly source: string
  readonly target: string
}

/** A row of the legend: a shape and what it means. */
export interface GraphLegendItem {
  readonly shape: GraphShape
  /** Drawn dashed: what a dashed node means. */
  readonly dashed?: boolean | undefined
  readonly label: string
}

export interface XY {
  readonly x: number
  readonly y: number
}

/** The most nodes the canvas draws: beyond, it asks to narrow down instead. */
export const GRAPH_MAX_NODES = 500

const keyOf = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`)

/**
 * The edges between known nodes, each pair once whatever its direction, none from a node to
 * itself: what is drawn.
 */
export const drawnEdges = (
  nodes: ReadonlyArray<GraphNode>,
  edges: ReadonlyArray<GraphEdge>,
): ReadonlyArray<GraphEdge> => {
  const known = new Set(nodes.map((node) => node.id))
  const seen = new Set<string>()
  const kept: Array<GraphEdge> = []
  for (const edge of edges) {
    if (edge.source === edge.target) continue
    if (!known.has(edge.source) || !known.has(edge.target)) continue
    const key = keyOf(edge.source, edge.target)
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(edge)
  }
  return kept
}

/** Each node's neighbours, in either direction. */
export const neighboursOf = (
  edges: ReadonlyArray<GraphEdge>,
): ReadonlyMap<string, ReadonlySet<string>> => {
  const map = new Map<string, Set<string>>()
  const add = (from: string, to: string) => {
    const set = map.get(from) ?? new Set<string>()
    set.add(to)
    map.set(from, set)
  }
  for (const edge of edges) {
    if (edge.source === edge.target) continue
    add(edge.source, edge.target)
    add(edge.target, edge.source)
  }
  return map
}

/** The nodes at most `depth` links away from `focus`, itself included; nothing for an unknown one. */
export const withinDepth = (
  edges: ReadonlyArray<GraphEdge>,
  focus: string,
  depth: number,
): ReadonlySet<string> => {
  const neighbours = neighboursOf(edges)
  const reached = new Set([focus])
  let frontier = [focus]
  for (let step = 0; step < depth && frontier.length > 0; step++) {
    const next: Array<string> = []
    for (const id of frontier) {
      for (const other of neighbours.get(id) ?? []) {
        if (reached.has(other)) continue
        reached.add(other)
        next.push(other)
      }
    }
    frontier = next
  }
  return reached
}

/** What the canvas shows: every node, or those around `focus` within `depth`, and their edges. */
export const shownGraph = (
  nodes: ReadonlyArray<GraphNode>,
  edges: ReadonlyArray<GraphEdge>,
  focus: string | null,
  depth: number,
): { readonly nodes: ReadonlyArray<GraphNode>; readonly edges: ReadonlyArray<GraphEdge> } => {
  const drawn = drawnEdges(nodes, edges)
  if (focus === null || !nodes.some((node) => node.id === focus)) return { nodes, edges: drawn }
  const near = withinDepth(drawn, focus, Math.max(0, depth))
  const kept = nodes.filter((node) => near.has(node.id))
  return { nodes: kept, edges: drawn.filter((e) => near.has(e.source) && near.has(e.target)) }
}

/** Whether `count` nodes are too many to draw. */
export const isOverCap = (count: number, max: number = GRAPH_MAX_NODES) => count > max

export type Direction = "left" | "right" | "up" | "down"

const ANGLE: Record<Direction, number> = {
  right: 0,
  down: Math.PI / 2,
  left: Math.PI,
  up: -Math.PI / 2,
}

/**
 * Where an arrow goes from `from`: the neighbour most in that direction (within 90° of it), the
 * closest first among those as aligned; without a neighbour that way, the nearest node that way.
 * `null` when nothing lies that way.
 */
export const stepToward = (
  from: string,
  direction: Direction,
  positions: ReadonlyMap<string, XY>,
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
): string | null => {
  const start = positions.get(from)
  if (start === undefined) return null
  const wanted = ANGLE[direction]
  const best = (ids: Iterable<string>) => {
    let chosen: string | null = null
    let score = Number.POSITIVE_INFINITY
    for (const id of ids) {
      if (id === from) continue
      const at = positions.get(id)
      if (at === undefined) continue
      const dx = at.x - start.x
      const dy = at.y - start.y
      const distance = Math.hypot(dx, dy)
      if (distance === 0) continue
      let off = Math.abs(Math.atan2(dy, dx) - wanted)
      if (off > Math.PI) off = 2 * Math.PI - off
      if (off >= Math.PI / 2) continue
      // Mostly aligned first, then near: a neighbour straight ahead beats a closer one aside.
      const value = off * 1000 + distance
      if (value < score) {
        score = value
        chosen = id
      }
    }
    return chosen
  }
  return best(neighbours.get(from) ?? []) ?? best(positions.keys())
}

export interface View {
  readonly x: number
  readonly y: number
  readonly scale: number
}

export const MIN_SCALE = 0.2
export const MAX_SCALE = 3

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))

/**
 * The view that fits `points` in a `width` × `height` box with `padX` and `padY` around (wider
 * on the sides, where the labels run), not zoomed in beyond `maxScale`: the whole graph, or a
 * node and its neighbours.
 */
export const fitView = (
  points: ReadonlyArray<XY>,
  width: number,
  height: number,
  padX = 48,
  padY = padX,
  maxScale = 1.5,
): View => {
  if (points.length === 0 || width <= 0 || height <= 0)
    return { x: width / 2, y: height / 2, scale: 1 }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  const spanX = Math.max(maxX - minX, 1)
  const spanY = Math.max(maxY - minY, 1)
  const scale = clampScale(
    Math.min(
      Math.max(width - 2 * padX, 1) / spanX,
      Math.max(height - 2 * padY, 1) / spanY,
      maxScale,
    ),
  )
  return {
    x: width / 2 - ((minX + maxX) / 2) * scale,
    y: height / 2 - ((minY + maxY) / 2) * scale,
    scale,
  }
}

/** The view zoomed by `factor` around the point `at` of the box, which stays where it is. */
export const zoomAround = (view: View, factor: number, at: XY): View => {
  const scale = clampScale(view.scale * factor)
  const ratio = scale / view.scale
  return { x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio, scale }
}
