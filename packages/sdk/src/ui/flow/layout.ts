import dagre from "@dagrejs/dagre"
import { foldText } from "../primitives/comboboxOptions.ts"
import type { ExitRef, FlowEdge, FlowFrame, FlowNode, XY } from "./model.ts"

/**
 * The geometry of a card, which `FlowCard` draws: a header with the icon, label and summary
 * (`h-16`), then one row per exit (`h-6`, in `py-1`) when there are several. Known before the
 * cards are drawn, it lays them out.
 */
export const CARD_WIDTH = 256
const BORDER = 1
const HEADER = 64
const ROW = 24
const ROWS_PADDING = 4
/** Between a card and the one added after it. */
export const GAP = 80

type Shaped = Pick<FlowNode, "exits">

const hasRows = (node: Shaped) => node.exits.length > 1

export const cardHeight = (node: Shaped): number =>
  2 * BORDER + HEADER + (hasRows(node) ? BORDER + 2 * ROWS_PADDING + node.exits.length * ROW : 0)

/** From the top of the card, where its input handle is. */
export const INPUT_TOP = BORDER + HEADER / 2

/** From the top of the card, where the handle of its exit `index` is. */
export const exitTop = (node: Shaped, index: number): number =>
  hasRows(node)
    ? BORDER + HEADER + BORDER + ROWS_PADDING + index * ROW + ROW / 2
    : BORDER + HEADER / 2

/** Every card laid out left to right, in the order of the connections (dagre, v0's settings). */
export const layout = (
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
): Record<string, XY> => {
  const graph = new dagre.graphlib.Graph()
  graph.setGraph({ rankdir: "LR", nodesep: 36, ranksep: GAP, marginx: 0, marginy: 0 })
  graph.setDefaultEdgeLabel(() => ({}))
  for (const node of nodes) graph.setNode(node.id, { width: CARD_WIDTH, height: cardHeight(node) })
  for (const edge of edges) {
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) {
      graph.setEdge(edge.source, edge.target)
    }
  }
  dagre.layout(graph)
  return Object.fromEntries(
    nodes.map((node) => {
      const { x = 0, y = 0 } = graph.node(node.id)
      return [node.id, { x: x - CARD_WIDTH / 2, y: y - cardHeight(node) / 2 }]
    }),
  )
}

/** Where each card is: where I placed it, laid out with the others when one has no position. */
export const positionsOf = (
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
): Record<string, XY> => {
  const placed = nodes.every((node) => node.position !== undefined)
  const laidOut = placed ? {} : layout(nodes, edges)
  return Object.fromEntries(
    nodes.map((node) => [node.id, node.position ?? laidOut[node.id] ?? { x: 0, y: 0 }]),
  )
}

/** Where an edge leaves its exit and enters its card; `undefined` when one of them is unknown. */
const endsOf = (nodes: ReadonlyArray<FlowNode>, positions: Record<string, XY>, edge: FlowEdge) => {
  const source = nodes.find((node) => node.id === edge.source)
  const target = nodes.find((node) => node.id === edge.target)
  const at = positions[edge.source]
  const to = positions[edge.target]
  if (source === undefined || target === undefined || at === undefined || to === undefined) {
    return undefined
  }
  const index = Math.max(
    0,
    source.exits.findIndex((exit) => exit.id === edge.exit),
  )
  return {
    source,
    target,
    start: { x: at.x + CARD_WIDTH, y: at.y + exitTop(source, index) },
    end: { x: to.x, y: to.y + INPUT_TOP },
  }
}

/** How far a detour passes from the cards it goes around. */
const CLEARANCE = 28

/**
 * Where an edge goes around the cards, if it must: the height of its detour. An edge that would
 * cross a card passes above or below every card between its ends, whichever is shorter; one that
 * goes back to the left passes below them and below its ends; the page's own `route` first.
 * `undefined`: a plain curve.
 */
export const detourOf = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  edge: FlowEdge,
): number | undefined => {
  if (edge.route !== undefined) return edge.route
  const ends = endsOf(nodes, positions, edge)
  if (ends === undefined) return undefined
  const { source, target, start, end } = ends
  const box = (node: FlowNode) => {
    const { x, y } = positions[node.id] ?? { x: 0, y: 0 }
    return { x, y, right: x + CARD_WIDTH, bottom: y + cardHeight(node) }
  }
  const backward = end.x < start.x + 24
  const left = Math.min(start.x, end.x)
  const right = Math.max(start.x, end.x)
  const between = nodes
    .filter((node) => node !== source && node !== target)
    .map(box)
    .filter((card) => card.x < right && card.right > left)
  const top = Math.min(start.y, end.y) - 8
  const bottom = Math.max(start.y, end.y) + 8
  const blocked = between.some((card) => card.y < bottom && card.bottom > top)
  if (!backward && !blocked) return undefined
  const around = backward ? [...between, box(source), box(target)] : between
  const below = Math.max(...around.map((card) => card.bottom)) + CLEARANCE
  const above = Math.min(...around.map((card) => card.y)) - CLEARANCE
  const travel = (y: number) => Math.abs(start.y - y) + Math.abs(end.y - y)
  return backward || travel(below) <= travel(above) ? below : above
}

/** How far from xyflow's curve its control points are, as `getBezierPath` places them. */
const controlOffset = (distance: number) =>
  distance >= 0 ? 0.5 * distance : 0.25 * 25 * Math.sqrt(-distance)

/**
 * The line an edge draws, as points: its curve sampled, or the corners of its detour. Close
 * enough to the drawing to tell which line is under the pointer.
 */
export const edgePoints = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  edge: FlowEdge,
): ReadonlyArray<XY> => {
  const ends = endsOf(nodes, positions, edge)
  if (ends === undefined) return []
  const { start, end } = ends
  const detour = detourOf(nodes, positions, edge)
  if (detour !== undefined) {
    return [
      start,
      { x: start.x + 20, y: start.y },
      { x: start.x + 20, y: detour },
      { x: end.x - 20, y: detour },
      { x: end.x - 20, y: end.y },
      end,
    ]
  }
  const offset = controlOffset(end.x - start.x)
  const one = { x: start.x + offset, y: start.y }
  const two = { x: end.x - offset, y: end.y }
  return Array.from({ length: 17 }, (_, index) => {
    const t = index / 16
    const u = 1 - t
    const at = (a: number, b: number, c: number, d: number) =>
      u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d
    return { x: at(start.x, one.x, two.x, end.x), y: at(start.y, one.y, two.y, end.y) }
  })
}

/** From `point` to the segment from `a` to `b`. */
const distanceToSegment = (point: XY, a: XY, b: XY) => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t =
    length === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length))
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

/** How close to a line a card must be let go to move onto it. */
export const DROP_DISTANCE = 24

/**
 * The line a card `moving` would move onto if let go at `point`: the nearest one that takes a
 * card (`insert`) within `DROP_DISTANCE`, never one into or out of the card itself. `null`: a card
 * that is not on the canvas yet.
 */
export const dropEdgeAt = (
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
  positions: Record<string, XY>,
  moving: string | null,
  point: XY,
): FlowEdge | null => {
  let best: { edge: FlowEdge; distance: number } | null = null
  for (const edge of edges) {
    if (edge.insert !== true || edge.source === moving || edge.target === moving) continue
    const points = edgePoints(nodes, positions, edge)
    const distance = Math.min(
      ...points.slice(1).map((to, index) => distanceToSegment(point, points[index] ?? to, to)),
    )
    if (distance <= DROP_DISTANCE && (best === null || distance < best.distance)) {
      best = { edge, distance }
    }
  }
  return best?.edge ?? null
}

/** Between a frame and the cards or frames inside it. */
export const FRAME_PADDING = 16
/** Above the cards of a frame, the room its label takes. */
export const FRAME_HEADER = 28

export interface Box extends XY {
  readonly width: number
  readonly height: number
}

/**
 * The box of each frame: around its cards and the frames inside it (those whose cards are some
 * of its own), with `FRAME_PADDING` on every side and `FRAME_HEADER` above; the page's own `box`
 * when it gives one. A frame with no card placed has no box.
 */
export const frameBoxes = (
  frames: ReadonlyArray<FlowFrame>,
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
): Record<string, Box> => {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const boxes: Record<string, Box> = {}
  const inside = (inner: FlowFrame, outer: FlowFrame) =>
    inner !== outer &&
    inner.nodes.length < outer.nodes.length &&
    inner.nodes.every((id) => outer.nodes.includes(id))
  const boxOf = (frame: FlowFrame): Box | undefined => {
    if (Object.hasOwn(boxes, frame.id)) return boxes[frame.id]
    if (frame.box !== undefined) {
      boxes[frame.id] = frame.box
      return frame.box
    }
    const parts = [
      ...frame.nodes.flatMap((id) => {
        const node = byId.get(id)
        const at = positions[id]
        return node === undefined || at === undefined
          ? []
          : [{ ...at, right: at.x + CARD_WIDTH, bottom: at.y + cardHeight(node) }]
      }),
      ...frames.flatMap((other) => {
        const box = inside(other, frame) ? boxOf(other) : undefined
        return box === undefined
          ? []
          : [{ x: box.x, y: box.y, right: box.x + box.width, bottom: box.y + box.height }]
      }),
    ]
    if (parts.length === 0) return undefined
    const x = Math.min(...parts.map((part) => part.x)) - FRAME_PADDING
    const y = Math.min(...parts.map((part) => part.y)) - FRAME_PADDING - FRAME_HEADER
    const box = {
      x,
      y,
      width: Math.max(...parts.map((part) => part.right)) + FRAME_PADDING - x,
      height: Math.max(...parts.map((part) => part.bottom)) + FRAME_PADDING - y,
    }
    boxes[frame.id] = box
    return box
  }
  for (const frame of frames) boxOf(frame)
  return boxes
}

/** The box around `nodes` and the frames of `around`, in the coordinates of the graph. */
const boundsOf = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  around: ReadonlyArray<Box> = [],
) => {
  const boxes = [
    ...nodes.flatMap((node) => {
      const at = positions[node.id]
      return at === undefined
        ? []
        : [{ ...at, right: at.x + CARD_WIDTH, bottom: at.y + cardHeight(node) }]
    }),
    ...around.map((box) => ({
      x: box.x,
      y: box.y,
      right: box.x + box.width,
      bottom: box.y + box.height,
    })),
  ]
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.right)) - x,
    height: Math.max(...boxes.map((box) => box.bottom)) - y,
  }
}

/** Where the labels of the cards read well. */
const READABLE_ZOOM = 0.75
/** Down to it, the whole graph is worth seeing at once: its labels still read, small. */
const OVERVIEW_ZOOM = 0.65
const MARGIN = 48
/** Under the cards, the zoom buttons and what a page floats there. */
const MARGIN_BOTTOM = 64
/** The canvas zooms out no further. */
export const MIN_ZOOM = 0.2

/** The part of the canvas that shows: its left is covered by `left` pixels. */
interface Shown {
  readonly width: number
  readonly height: number
  readonly left: number
}

/** The whole graph, its frames included, in the middle of the canvas, never larger than life. */
export const wholeViewport = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  around: ReadonlyArray<Box>,
  shown: Shown,
): XY & { readonly zoom: number } => {
  if (nodes.length === 0) return { x: shown.left, y: 0, zoom: 1 }
  const all = boundsOf(nodes, positions, around)
  const width = shown.width - shown.left - 2 * MARGIN
  const height = shown.height - MARGIN - MARGIN_BOTTOM
  const zoom = Math.max(MIN_ZOOM, Math.min(1, width / all.width, height / all.height))
  return {
    x: shown.left + MARGIN + (width - all.width * zoom) / 2 - all.x * zoom,
    y: MARGIN + (height - all.height * zoom) / 2 - all.y * zoom,
    zoom,
  }
}

/**
 * Where to look first, in a canvas of `frame` whose left is covered by `left` pixels: the whole
 * graph when it still reads at that size; else, at a zoom where it reads, the beginning of the
 * graph, unless the cards of `focus` (what runs or waits for me) do not show there: then them.
 */
export const homeViewport = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  frame: Shown,
  focus: ReadonlyArray<string>,
  around: ReadonlyArray<Box> = [],
): XY & { readonly zoom: number } => {
  if (nodes.length === 0) return { x: frame.left, y: 0, zoom: 1 }
  const all = boundsOf(nodes, positions, around)
  const focused = nodes.filter((node) => focus.includes(node.id))
  const width = frame.width - frame.left - 2 * MARGIN
  const height = frame.height - 2 * MARGIN
  const fit = Math.min(width / all.width, height / all.height)
  const fits = fit >= OVERVIEW_ZOOM
  const zoom = fits ? Math.min(1, fit) : READABLE_ZOOM
  /** The shift that centres a box from `start`, of `size`, when it fits, else shows its start. */
  const centred = (space: number, start: number, size: number) =>
    Math.max(0, (space - size * zoom) / 2) - start * zoom
  const graphX = centred(width, all.x, all.width)
  const graphY = centred(height, all.y, all.height)
  if (fits || focused.length === 0)
    return { x: frame.left + MARGIN + graphX, y: MARGIN + graphY, zoom }
  const target = boundsOf(focused, positions)
  const shows = (shift: number, space: number, start: number, size: number) =>
    start * zoom + shift >= 0 && (start + size) * zoom + shift <= space
  return {
    x:
      frame.left +
      MARGIN +
      (shows(graphX, width, target.x, target.width)
        ? graphX
        : centred(width, target.x, target.width)),
    y:
      MARGIN +
      (shows(graphY, height, target.y, target.height)
        ? graphY
        : centred(height, target.y, target.height)),
    zoom,
  }
}

/** The height of a card with one exit, as a card added on the canvas has until it is shaped. */
const NEW_HEIGHT = cardHeight({ exits: [] })

/** Whether a new card at `spot` would cover a card, or come too close to it. */
const covers = (nodes: ReadonlyArray<FlowNode>, positions: Record<string, XY>, spot: XY) =>
  nodes.some((node) => {
    const at = positions[node.id]
    return (
      at !== undefined &&
      spot.x < at.x + CARD_WIDTH + GAP / 2 &&
      at.x < spot.x + CARD_WIDTH + GAP / 2 &&
      spot.y < at.y + cardHeight(node) + 16 &&
      at.y < spot.y + NEW_HEIGHT + 16
    )
  })

/** `spot`, or the first place below it where a new card covers no card. */
export const freeSpot = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  spot: XY,
): XY => {
  let free = spot
  while (covers(nodes, positions, free)) free = { ...free, y: free.y + NEW_HEIGHT + 24 }
  return free
}

/**
 * Where a card goes when it is added after `from`: on its right, its input facing the exit, or
 * lower down if a card is already there.
 */
export const spotAfter = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  from: ExitRef,
): XY => {
  const source = nodes.find((node) => node.id === from.source)
  const at = positions[from.source]
  if (source === undefined || at === undefined) return { x: 0, y: 0 }
  const index = Math.max(
    0,
    source.exits.findIndex((exit) => exit.id === from.exit),
  )
  return freeSpot(nodes, positions, {
    x: at.x + CARD_WIDTH + GAP,
    y: at.y + exitTop(source, index) - INPUT_TOP,
  })
}

/** In lower case and without accents, so that "resume" finds "Résumé": the combobox's. */
export { foldText } from "../primitives/comboboxOptions.ts"

/**
 * The items whose label, type or keywords hold every word of `query`, in their groups' order;
 * when none does, those whose description does.
 */
export const matchingItems = <
  A extends {
    readonly type: string
    readonly label: string
    readonly description: string
    readonly group: string
    readonly keywords?: string | undefined
  },
>(
  items: ReadonlyArray<A>,
  query: string,
): ReadonlyArray<A> => {
  const words = foldText(query).split(/\s+/).filter(Boolean)
  const holds = (text: string) => words.every((word) => foldText(text).includes(word))
  const named = items.filter((item) => holds(`${item.label} ${item.type} ${item.keywords ?? ""}`))
  const found =
    named.length > 0 ? named : items.filter((item) => holds(`${item.label} ${item.description}`))
  const groups = [...new Set(items.map((item) => item.group))]
  return groups.flatMap((group) => found.filter((item) => item.group === group))
}
