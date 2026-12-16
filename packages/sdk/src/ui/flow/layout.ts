import dagre from "@dagrejs/dagre"
import { foldText } from "../primitives/comboboxOptions.ts"
import type { ExitRef, FlowEdge, FlowNode, XY } from "./model.ts"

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

/** How far a detour passes from the cards it goes around. */
const CLEARANCE = 28

/**
 * Where an edge goes around the cards, if it must: the height of its detour. An edge that would
 * cross a card passes above or below every card between its ends, whichever is shorter; one that
 * goes back to the left passes below them and below its ends. `undefined`: a plain curve.
 */
export const detourOf = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  edge: FlowEdge,
): number | undefined => {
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
  const start = { x: at.x + CARD_WIDTH, y: at.y + exitTop(source, index) }
  const end = { x: to.x, y: to.y + INPUT_TOP }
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

/** The box around `nodes`, in the coordinates of the graph. */
const boundsOf = (nodes: ReadonlyArray<FlowNode>, positions: Record<string, XY>) => {
  const boxes = nodes.flatMap((node) => {
    const at = positions[node.id]
    return at === undefined
      ? []
      : [{ ...at, right: at.x + CARD_WIDTH, bottom: at.y + cardHeight(node) }]
  })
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

/**
 * Where to look first, in a canvas of `frame` whose left is covered by `left` pixels: the whole
 * graph when it still reads at that size; else, at a zoom where it reads, the beginning of the
 * graph, unless the cards of `focus` (what runs or waits for me) do not show there: then them.
 */
export const homeViewport = (
  nodes: ReadonlyArray<FlowNode>,
  positions: Record<string, XY>,
  frame: { readonly width: number; readonly height: number; readonly left: number },
  focus: ReadonlyArray<string>,
): XY & { readonly zoom: number } => {
  if (nodes.length === 0) return { x: frame.left, y: 0, zoom: 1 }
  const all = boundsOf(nodes, positions)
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
