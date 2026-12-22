import {
  type AriaLabelConfig,
  Background,
  BackgroundVariant,
  type Connection,
  MiniMap,
  type OnConnectEnd,
  type OnEdgesChange,
  type OnNodeDrag,
  type OnNodesChange,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  ViewportPortal,
} from "@xyflow/react"
import { Maximize, Wand, ZoomIn, ZoomOut } from "lucide-react"
import {
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { TINT } from "../primitives/tones.ts"
import type { LucideIcon, Tint } from "../types.ts"
import { type FlowActions, FlowContext } from "./context.ts"
import { type CardNode, FlowCard } from "./FlowCard.tsx"
import { ArrowMarkers, ArrowScope, FlowLine, type LineEdge, type LineTone } from "./FlowLine.tsx"
import { FlowPalette, FlowPaletteButton, FlowQuickAdd } from "./FlowPicker.tsx"
import {
  type Box,
  CARD_WIDTH,
  cardHeight,
  detourOf,
  dropEdgeAt,
  frameBoxes,
  freeSpot,
  homeViewport,
  INPUT_TOP,
  layout,
  MIN_ZOOM,
  positionsOf,
  spotAfter,
  wholeViewport,
} from "./layout.ts"
import {
  type ExitRef,
  FLOW_DRAG_TYPE,
  type FlowEdge,
  type FlowFlash,
  type FlowFrame,
  type FlowNode,
  type FlowPickItem,
  type FlowStatus,
  type XY,
} from "./model.ts"

export interface FlowCanvasProps {
  readonly nodes: ReadonlyArray<FlowNode>
  readonly edges: ReadonlyArray<FlowEdge>
  /** Frames drawn around blocks of cards, under them; the page leaves them room. */
  readonly frames?: ReadonlyArray<FlowFrame> | undefined
  /** `view`: read-only, each card shown with its status. */
  readonly mode: "edit" | "view"
  /** What the canvas is, for screen readers ("Workflow canvas"). */
  readonly label?: string | undefined
  /**
   * The selected cards. Selected by the page rather than on the canvas (an issue in a list, a
   * card that waits for me), a card out of view is brought into it.
   */
  readonly selected: ReadonlyArray<string>
  readonly onSelect: (ids: ReadonlyArray<string>) => void
  /** What can be added, in the palette and the quick-add menu. */
  readonly palette?: ReadonlyArray<FlowPickItem> | undefined
  /** The palette's search field, for a shortcut that focuses it. */
  readonly paletteSearch?: RefObject<HTMLInputElement | null> | undefined
  /** Cards dragged or moved by the keyboard, once let go: one gesture, one call. */
  readonly onMove?: ((moves: Readonly<Record<string, XY>>) => void) | undefined
  /**
   * An exit now leads to `target`: in place of its former target, unless it takes several. Absent:
   * the page draws the lines (a tree of steps), and none is made nor removed by hand.
   */
  readonly onConnect?: ((source: string, exit: string, target: string) => void) | undefined
  /**
   * Cards and connections removed in one gesture. The connections of a removed card are not
   * listed: removing the card removes them. A join is never removed.
   */
  readonly onDelete?:
    | ((removed: {
        readonly nodes: ReadonlyArray<string>
        readonly edges: ReadonlyArray<FlowEdge>
      }) => void)
    | undefined
  /**
   * A card of `type` to add at `position`, connected after `from` when there is one. An exit that
   * already leads somewhere by a line that takes a card (`FlowEdge.insert`: its "+", or an item
   * dropped on it): the card goes in the middle of that line.
   */
  readonly onAdd?: ((type: string, position: XY, from?: ExitRef) => void) | undefined
  /** Each new value opens the quick-add menu after that exit, for a shortcut that adds a card. */
  readonly addFrom?: { readonly from: ExitRef; readonly key: number } | null | undefined
  /**
   * A card dragged alone and let go on a line that takes a card: it moves there, in place of
   * where it was. The page places it again; `onMove` is not called for that gesture.
   */
  readonly onMoveTo?: ((node: string, edge: FlowEdge) => void) | undefined
  /** "Tidy up" laid every card out again. */
  readonly onTidyUp?: ((positions: Readonly<Record<string, XY>>) => void) | undefined
  /** Cards that flash (those Claude just changed): brought into view if out of it. */
  readonly flashed?: FlowFlash | null | undefined
  /** Each new value shows the whole graph (once Claude built it, card after card). */
  readonly overview?: number | undefined
  readonly className?: string | undefined
  /**
   * What the page puts at the foot of the canvas (a bar of buttons), beside the zoom buttons: in
   * the room the palette and the minimap leave, or on a line above the zoom buttons once that is
   * too narrow. Its own container (`@container`), so that it says less as it narrows.
   */
  readonly foot?: ReactNode
  /** Drawn over the canvas (xyflow `Panel`s). */
  readonly children?: ReactNode
}

const NODE_TYPES = { card: FlowCard }
const EDGE_TYPES = { line: FlowLine }
/** How far the "+" of an exit reaches out of its card. */
const PLUS_REACH = 44
const DELETE_KEYS = ["Delete", "Backspace"]
/** The width the palette takes on the left of the canvas, margins included. */
const PALETTE_WIDTH = 256 + 12
/** With less room than this beside the palette, it opens over the canvas as a menu does. */
const BESIDE_PALETTE = 140
/** From this width, the palette of an empty graph shows unfolded unless I folded it. */
const ROOMY_CANVAS = 960
/**
 * With less room than this beside the palette, the minimap would cover the cards it is there to
 * find: it does not show.
 */
const MINIMAP_CANVAS = 768
/** The width the minimap takes on the right of the canvas, margins included. */
const MINIMAP_WIDTH = 200 + 15 + 12
/** The room kept between a card brought into view and the edges of the canvas. */
const MARGIN = 24
/** The zoom below which the cards are hard to read: brought into view, cards come back above it. */
const READABLE = 0.6

/** What a run is first shown around: what runs, waits for me, or went wrong. */
const FOCUSED: ReadonlyArray<FlowStatus> = ["running", "waiting", "failed", "interrupted"]

interface Menu {
  readonly from: ExitRef
  readonly at: XY
  readonly place: { readonly left: number; readonly top: number }
  /** What had the focus, given back when the menu closes. */
  readonly opener: Element | null
}

const MENU_WIDTH = 288
const MENU_HEIGHT = 384

/**
 * A graph drawn left to right (v0's workflow canvas): cards, their exits and the connections
 * between them. The page owns the graph: the canvas draws it and tells what I do to it, and keeps
 * only what is passing (a drag, a hovered edge, a menu). Shift+click and Shift+drag select several
 * cards; in edit mode they are dragged, moved with the arrows and removed with Delete.
 */
export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  )
}

function Flow({
  nodes,
  edges,
  frames = [],
  mode,
  label,
  selected,
  onSelect,
  palette = [],
  paletteSearch,
  onMove,
  onConnect,
  onDelete,
  onAdd,
  addFrom = null,
  onMoveTo,
  onTidyUp,
  flashed = null,
  overview = 0,
  className,
  foot,
  children,
}: FlowCanvasProps) {
  const t = useT(ComponentsMessages)
  const flow = useReactFlow<CardNode, LineEdge>()
  const scope = useId().replace(/[^A-Za-z0-9_-]/g, "")
  const wrapper = useRef<HTMLDivElement>(null)
  const edit = mode === "edit"
  const [dragged, setDragged] = useState<Readonly<Record<string, XY>>>({})
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null)
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null)
  /** The line a card dragged alone would move onto, if let go now. */
  const [dropEdge, setDropEdge] = useState<FlowEdge | null>(null)
  const dropping = useRef<{ readonly node: string; readonly edge: FlowEdge } | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [paletteChoice, setPaletteChoice] = useState<boolean | null>(null)
  const [paletteOver, setPaletteOver] = useState(false)
  const [width, setWidth] = useState(0)
  const [openedEmpty] = useState(() => nodes.every((node) => !node.hasInput))
  // Too narrow for both: the palette is folded (unfolded again with the room), and one I open is
  // there until I pick in it.
  const narrow = width > 0 && width < PALETTE_WIDTH + BESIDE_PALETTE
  const paletteShown = narrow
    ? paletteOver
    : (paletteChoice ?? (openedEmpty && width >= ROOMY_CANVAS))
  const showPalette = (show: boolean) => (narrow ? setPaletteOver(show) : setPaletteChoice(show))
  const [ready, setReady] = useState(false)
  const withPalette = edit && palette.length > 0
  const covered = withPalette && paletteShown && !narrow ? PALETTE_WIDTH : 0
  const minimap = width === 0 || width - covered >= MINIMAP_CANVAS
  useEffect(() => {
    if (!narrow) setPaletteOver(false)
  }, [narrow])
  const adds = withPalette && onAdd !== undefined
  const chosen = useMemo(() => new Set(selected), [selected])

  const positions = useMemo(() => positionsOf(nodes, edges), [nodes, edges])
  const shown = useMemo(() => ({ ...positions, ...dragged }), [positions, dragged])
  const cards = useMemo(
    () => cardsOf(nodes, edges, shown, chosen, edit, flashed, onMove !== undefined),
    [nodes, edges, shown, chosen, edit, flashed, onMove],
  )
  const lines = useMemo(
    () =>
      linesOf(nodes, edges, shown, edit, {
        selected: dropEdge?.id ?? selectedEdge,
        hovered: hoveredEdge,
        connects: onConnect !== undefined,
        insert: adds ? (from, to) => t("flowInsert", { from, to }) : null,
      }),
    [nodes, edges, shown, selectedEdge, hoveredEdge, dropEdge, edit, onConnect, adds, t],
  )
  const boxes = useMemo(() => frameBoxes(frames, nodes, shown), [frames, nodes, shown])
  // The page places the cards: the arrows are its own, and only Enter and Space are left to say.
  const placed = edit && onMove === undefined
  const help = t(placed ? "flowNodeHelpPlaced" : edit ? "flowNodeHelpEdit" : "flowNodeHelpView")
  const aria = useMemo(
    (): Partial<AriaLabelConfig> => ({
      "node.a11yDescription.default": help,
      "node.a11yDescription.keyboardDisabled": help,
      "node.a11yDescription.ariaLiveMessage": ({ x, y }) => t("flowMoved", { x, y }),
      "edge.a11yDescription.default": t("flowEdgeHelp"),
      "handle.ariaLabel": t("flowHandle"),
    }),
    [t, help],
  )

  const leaving = useRef<number | undefined>(undefined)
  const hoverEdge = useCallback((id: string | null) => {
    window.clearTimeout(leaving.current)
    if (id === null) leaving.current = window.setTimeout(() => setHoveredEdge(null), 150)
    else setHoveredEdge(id)
  }, [])

  const openMenu = useCallback((from: ExitRef, at: XY, anchor: XY) => {
    const box = wrapper.current?.getBoundingClientRect() ?? new DOMRect()
    const left = Math.max(8, Math.min(anchor.x - box.left, box.width - MENU_WIDTH - 8))
    const top = Math.max(8, Math.min(anchor.y - box.top, box.height - MENU_HEIGHT - 8))
    setMenu({ from, at, place: { left, top }, opener: document.activeElement })
  }, [])
  const closeMenu = () => {
    if (menu?.opener instanceof HTMLElement && menu.opener.isConnected) menu.opener.focus()
    setMenu(null)
  }

  const reveal = useCallback(
    (id: string) => {
      const node = nodes.find((candidate) => candidate.id === id)
      const at = positions[id]
      const box = wrapper.current?.getBoundingClientRect()
      // A canvas with no size yet has nowhere to move to.
      if (node === undefined || at === undefined || box === undefined || box.width === 0) return
      const viewport = flow.getViewport()
      const zoom = Math.max(viewport.zoom, READABLE)
      const scale = zoom / viewport.zoom
      // Around the middle of the canvas when the zoom changes, so that the cards keep their place.
      const middle = { x: box.width / 2, y: box.height / 2 }
      const x = middle.x - (middle.x - viewport.x) * scale
      const y = middle.y - (middle.y - viewport.y) * scale
      const shift = (start: number, size: number, from: number, to: number) => {
        const out = start < from || start + size > to
        return size > to - from || (!edit && out)
          ? from + (to - from - size) / 2 - start
          : start < from
            ? from - start
            : Math.min(0, to - (start + size))
      }
      // With the "+" of its exits, which stick out on its right.
      const across = CARD_WIDTH + (adds ? PLUS_REACH : 0)
      const dx = shift(at.x * zoom + x, across * zoom, covered + MARGIN, box.width - MARGIN)
      const dy = shift(at.y * zoom + y, cardHeight(node) * zoom, MARGIN, box.height - MARGIN)
      if (dx === 0 && dy === 0 && scale === 1) return
      void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 300 })
    },
    [nodes, positions, flow, covered, edit, adds],
  )

  useLayoutEffect(() => {
    const element = wrapper.current
    if (element === null) return
    setWidth(element.getBoundingClientRect().width)
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // A card the page selects, rather than a click, is brought into view.
  const only = selected.length === 1 ? (selected[0] ?? null) : null
  const chosenHere = useRef(only)
  const select = (ids: ReadonlyArray<string>) => {
    chosenHere.current = ids.length === 1 ? (ids[0] ?? null) : null
    onSelect(ids)
  }
  useEffect(() => {
    if (only === chosenHere.current) return
    chosenHere.current = only
    if (only === null) return
    reveal(only)
    requestAnimationFrame(() => {
      const focused = document.activeElement
      const onCard =
        focused?.matches(".react-flow__node") === true &&
        wrapper.current?.contains(focused) === true
      if (focused !== document.body && !onCard) return
      wrapper.current
        ?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(only)}"]`)
        ?.focus({ preventScroll: true })
    })
  }, [only, reveal])

  // The canvas narrowed (a panel opened beside it): the selected card stays in view.
  const shownWidth = useRef(width)
  useEffect(() => {
    const narrowed = width < shownWidth.current
    shownWidth.current = width
    if (narrowed && only !== null) reveal(only)
  }, [width, only, reveal])

  // The page laid the graph out again and the selected card went elsewhere (moved on a line, an
  // undo): the canvas follows it. A card I place myself stays under my pointer.
  const spot = only === null ? undefined : positions[only]
  const stood = useRef({ id: only, x: spot?.x, y: spot?.y })
  useEffect(() => {
    const before = stood.current
    stood.current = { id: only, x: spot?.x, y: spot?.y }
    if (only === null || only !== before.id || onMove !== undefined) return
    if (spot?.x !== before.x || spot?.y !== before.y) reveal(only)
  }, [only, spot?.x, spot?.y, onMove, reveal])

  // Cards that flash out of view: the canvas moves so that they show.
  const flashedIn = useRef(flashed)
  useEffect(() => {
    if (flashed === flashedIn.current) return
    flashedIn.current = flashed
    const box = wrapper.current?.getBoundingClientRect()
    if (flashed === null || box === undefined || nodes.length === 0) return
    const { x, y, zoom } = flow.getViewport()
    const out = flashed.ids.some((id) => {
      const node = nodes.find((candidate) => candidate.id === id)
      const at = positions[id]
      if (node === undefined || at === undefined) return false
      const left = at.x * zoom + x
      const top = at.y * zoom + y
      return (
        left < covered ||
        top < 0 ||
        left + CARD_WIDTH * zoom > box.width ||
        top + cardHeight(node) * zoom > box.height
      )
    })
    if (!out) return
    const all = nodes.map((node) => ({ node, at: positions[node.id] ?? { x: 0, y: 0 } }))
    const graphWidth =
      Math.max(...all.map(({ at }) => at.x + CARD_WIDTH)) - Math.min(...all.map(({ at }) => at.x))
    const graphHeight =
      Math.max(...all.map(({ node, at }) => at.y + cardHeight(node))) -
      Math.min(...all.map(({ at }) => at.y))
    const whole = Math.min(
      (box.width - covered - 96) / graphWidth,
      (box.height - 112) / graphHeight,
    )
    const focus = whole >= READABLE ? {} : { nodes: flashed.ids.map((id) => ({ id })) }
    requestAnimationFrame(
      () =>
        void flow.fitView({
          padding: { top: "48px", right: "48px", bottom: "64px", left: `${covered + 48}px` },
          ...focus,
          maxZoom: zoom,
          duration: 400,
        }),
    )
  }, [flashed, nodes, positions, covered, flow])

  /** The whole graph in view, its frames included. */
  const showWhole = (duration: number) => {
    const box = wrapper.current?.getBoundingClientRect()
    if (box === undefined || box.width === 0) return
    const canvas = { width: box.width, height: box.height, left: covered }
    void flow.setViewport(wholeViewport(nodes, positions, Object.values(boxes), canvas), {
      duration,
    })
  }
  // Read by the effects below as it is when their delay ends.
  const shownWhole = useRef(showWhole)
  useEffect(() => {
    shownWhole.current = showWhole
  })

  const overviewIn = useRef(overview)
  useEffect(() => {
    if (overview === overviewIn.current) return
    overviewIn.current = overview
    const settled = window.setTimeout(() => shownWhole.current(400), 200)
    return () => window.clearTimeout(settled)
  }, [overview])

  // A run that ends with nothing to follow shows whole: the way it went.
  const live = nodes.some((node) => node.status === "running" || node.status === "waiting")
  const wasLive = useRef(live)
  const ended = useRef(false)
  useEffect(() => {
    if (wasLive.current !== live) ended.current = !live
    wasLive.current = live
    if (edit || !ended.current || selected.length > 0) return
    const settled = window.setTimeout(() => {
      ended.current = false
      shownWhole.current(300)
    }, 200)
    return () => window.clearTimeout(settled)
  }, [live, edit, selected])

  const actions = useMemo((): FlowActions => {
    const quickAdd = (from: ExitRef, anchor: DOMRect) =>
      openMenu(from, spotAfter(nodes, positions, from), {
        x: anchor.right + 8,
        y: anchor.top - 16,
      })
    return {
      mode,
      quickAdd: adds ? quickAdd : null,
      disconnect:
        onConnect === undefined ? null : (edge) => onDelete?.({ nodes: [], edges: [edge] }),
      insert: adds
        ? (edge, anchor) => quickAdd({ source: edge.source, exit: edge.exit }, anchor)
        : null,
      hoverEdge,
    }
  }, [mode, nodes, positions, onDelete, onConnect, adds, hoverEdge, openMenu])

  const addedFrom = useRef(addFrom)
  useEffect(() => {
    if (addFrom === addedFrom.current) return
    addedFrom.current = addFrom
    if (addFrom === null || actions.quickAdd === null) return
    const { from } = addFrom
    const card = wrapper.current?.querySelector(
      `.react-flow__node[data-id="${CSS.escape(from.source)}"]`,
    )
    if (card == null) return
    reveal(from.source)
    actions.quickAdd(from, card.getBoundingClientRect())
  }, [addFrom, actions, reveal])

  const onFocus = (event: FocusEvent) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches(":focus-visible")) return
    const edge = target.closest(".react-flow__edge")?.getAttribute("data-id")
    const card = target.closest(".react-flow__node")
    const node =
      edge != null
        ? edges.find((candidate) => candidate.id === edge)?.source
        : card !== target
          ? card?.getAttribute("data-id")
          : undefined
    if (node != null) reveal(node)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (!placed || (event.key !== "Enter" && event.key !== " ")) return
    const target = event.target
    if (!(target instanceof Element) || !target.matches(".react-flow__node")) return
    const id = target.getAttribute("data-id")
    if (id === null) return
    event.preventDefault()
    select([id])
  }

  const onNodesChange: OnNodesChange<CardNode> = (changes) => {
    const moved: Record<string, XY> = {}
    let next: Set<string> | null = null
    for (const change of changes) {
      if (change.type === "position" && change.position !== undefined) {
        const { id, position } = change
        if (change.dragging === true) setDragged((all) => ({ ...all, [id]: position }))
        else moved[id] = position
      }
      if (change.type === "select") {
        next ??= new Set(chosen)
        if (change.selected) next.add(change.id)
        else next.delete(change.id)
      }
    }
    // Let go on a line that takes it: the card moves there, and its place is the page's again.
    const drop = dropping.current
    if (drop !== null && Object.hasOwn(moved, drop.node)) {
      dropping.current = null
      setDropEdge(null)
      delete moved[drop.node]
      onMoveTo?.(drop.node, drop.edge)
      setDragged((all) =>
        Object.fromEntries(Object.entries(all).filter(([id]) => id !== drop.node)),
      )
    }
    if (Object.keys(moved).length > 0) {
      onMove?.(moved)
      setDragged((all) =>
        Object.fromEntries(Object.entries(all).filter(([id]) => !Object.hasOwn(moved, id))),
      )
    }
    if (next !== null) {
      const ids = nodes.flatMap((node) => (next?.has(node.id) === true ? [node.id] : []))
      if (ids.length !== selected.length || ids.some((id, index) => id !== selected[index])) {
        select(ids)
        if (ids.length > 0) setSelectedEdge(null)
      }
    }
  }
  const onNodeDrag: OnNodeDrag<CardNode> = (event, node, moving) => {
    const point = flow.screenToFlowPosition(clientPointOf(event))
    const edge =
      onMoveTo === undefined || moving.length !== 1
        ? null
        : dropEdgeAt(nodes, edges, shown, node.id, point)
    dropping.current = edge === null ? null : { node: node.id, edge }
    if (edge?.id !== dropEdge?.id) setDropEdge(edge)
  }
  const onNodeDragStop = () => {
    dropping.current = null
    setDropEdge(null)
  }

  const onEdgesChange: OnEdgesChange<LineEdge> = (changes) => {
    for (const change of changes) {
      if (change.type === "select" && change.selected) {
        setSelectedEdge(change.id)
        select([])
      }
    }
  }

  const connect = ({ source, sourceHandle, target }: Connection) => {
    if (sourceHandle != null) onConnect?.(source, sourceHandle, target)
  }
  // Dropped on a card rather than on its input, a connection still leads to it; dropped on the
  // empty canvas, it opens the quick-add menu there.
  const onConnectEnd: OnConnectEnd = (event, state) => {
    setConnecting(false)
    const source = state.fromNode?.id
    const exit = state.fromHandle?.id
    if (state.isValid === true || source === undefined || typeof exit !== "string") return
    const point = clientPointOf(event)
    const under = document.elementFromPoint(point.x, point.y)
    const target = under?.closest(".react-flow__node")?.getAttribute("data-id")
    if (typeof target === "string") {
      const reachable = nodes.some((node) => node.id === target && node.hasInput)
      if (reachable && target !== source) onConnect?.(source, exit, target)
    } else if (under?.closest(".react-flow__pane") && actions.quickAdd !== null) {
      const at = flow.screenToFlowPosition(point)
      openMenu({ source, exit }, { x: at.x, y: at.y - INPUT_TOP }, point)
    }
  }

  const remove = (removed: { nodes: CardNode[]; edges: LineEdge[] }) => {
    const gone = new Set(removed.nodes.map((node) => node.id))
    const cut = removed.edges.flatMap((edge) =>
      edge.data === undefined ||
      edge.data.edge.kind === "join" ||
      gone.has(edge.source) ||
      gone.has(edge.target)
        ? []
        : [edge.data.edge],
    )
    setSelectedEdge(null)
    if (gone.size > 0 || cut.length > 0) onDelete?.({ nodes: [...gone], edges: cut })
  }

  /** The line that takes a card under an item dragged from the palette. */
  const lineUnder = (event: DragEvent) =>
    dropEdgeAt(
      nodes,
      edges,
      shown,
      null,
      flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
    )
  const onDragOver = (event: DragEvent) => {
    if (!edit || !event.dataTransfer.types.includes(FLOW_DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    const line = lineUnder(event)
    if (line?.id !== dropEdge?.id) setDropEdge(line)
  }
  const onDrop = (event: DragEvent) => {
    if (!edit) return
    setDropEdge(null)
    const type = event.dataTransfer.getData(FLOW_DRAG_TYPE)
    const target = event.target instanceof Element ? event.target : null
    const onCanvas = target?.closest(".react-flow") && !target.closest(".react-flow__panel")
    if (type === "" || !onCanvas) return
    event.preventDefault()
    const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const line = lineUnder(event)
    onAdd?.(
      type,
      { x: at.x - CARD_WIDTH / 2, y: at.y - INPUT_TOP },
      ...(line === null ? [] : [{ source: line.source, exit: line.exit }]),
    )
  }
  /** An item clicked in the palette goes in the middle of what I see, on a free spot. */
  const addInView = (type: string) => {
    const box = wrapper.current?.getBoundingClientRect()
    if (box === undefined) return
    const middle = flow.screenToFlowPosition({
      x: (box.left + covered + box.right) / 2,
      y: (box.top + box.bottom) / 2,
    })
    onAdd?.(
      type,
      freeSpot(nodes, positions, { x: middle.x - CARD_WIDTH / 2, y: middle.y - INPUT_TOP }),
    )
  }

  const goHome = (duration: number) => {
    const box = wrapper.current?.getBoundingClientRect()
    if (box === undefined || box.width === 0) return
    const focus =
      !edit && only !== null
        ? [only]
        : nodes.flatMap((node) =>
            node.status !== undefined && FOCUSED.includes(node.status) ? [node.id] : [],
          )
    if (!edit && !live && focus.length === 0 && nodes.some((node) => node.status !== undefined)) {
      showWhole(duration)
      return
    }
    const frame = { width: box.width, height: box.height, left: covered }
    void flow.setViewport(homeViewport(nodes, positions, frame, focus, Object.values(boxes)), {
      duration,
    })
  }

  const homeOnceLaidOut = useRef(false)
  const tidyUp = () => {
    homeOnceLaidOut.current = true
    onTidyUp?.(layout(nodes, edges))
  }
  useEffect(() => {
    if (!homeOnceLaidOut.current) return
    homeOnceLaidOut.current = false
    goHome(300)
  })

  const pick = (type: string) => {
    if (menu === null) return
    onAdd?.(type, menu.at, menu.from)
    closeMenu()
  }

  return (
    <FlowContext value={actions}>
      <ArrowScope value={scope}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: drops from the palette, whose items also add on click or Enter; follows the focus of what it holds. */}
        <div
          ref={wrapper}
          className={cx("daive-flow relative size-full", connecting && "connecting", className)}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
        >
          <ArrowMarkers scope={scope} />
          {withPalette &&
            (paletteShown ? (
              <FlowPalette
                items={palette}
                onPick={(type) => {
                  addInView(type)
                  setPaletteOver(false)
                }}
                onHide={() => showPalette(false)}
                searchRef={paletteSearch}
              />
            ) : (
              <FlowPaletteButton onShow={() => showPalette(true)} />
            ))}
          {/* Its lines go up from the bottom, so their start is the bottom too. */}
          <div
            style={{ left: covered + 12, right: foot != null && minimap ? MINIMAP_WIDTH : 12 }}
            hidden={narrow && paletteShown}
            className="pointer-events-none absolute bottom-3 z-10 flex flex-wrap-reverse items-start gap-x-3 gap-y-2"
          >
            <Controls
              fit={() => showWhole(300)}
              {...(edit && onTidyUp !== undefined ? { tidyUp } : {})}
            />
            {foot == null ? null : (
              <div className="@container min-w-0 flex-[1_1_15rem]">{foot}</div>
            )}
          </div>
          <ReactFlow
            aria-label={label ?? t("flowCanvas")}
            className={cx(!ready && "opacity-0")}
            nodes={cards}
            edges={lines}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onEdgesChange={onEdgesChange}
            onDelete={remove}
            // Delete pressed in a dialog over the canvas is not for it.
            onBeforeDelete={async () =>
              document.querySelector("dialog[open], [role=dialog][data-state=open]") === null
            }
            onConnect={connect}
            onConnectStart={() => setConnecting(true)}
            onConnectEnd={onConnectEnd}
            onPaneClick={() => {
              select([])
              setSelectedEdge(null)
            }}
            onEdgeMouseEnter={(_, edge) => hoverEdge(edge.id)}
            onEdgeMouseLeave={() => hoverEdge(null)}
            nodesDraggable={edit}
            nodesConnectable={edit && onConnect !== undefined}
            // Read only inside a page that scrolls: the wheel scrolls the page, the buttons zoom.
            zoomOnScroll={edit}
            preventScrolling={edit}
            elementsSelectable
            disableKeyboardA11y={placed}
            deleteKeyCode={edit ? DELETE_KEYS : null}
            selectionKeyCode="Shift"
            multiSelectionKeyCode="Shift"
            connectionRadius={32}
            connectionLineStyle={{ stroke: "var(--flow-edge-selected)", strokeWidth: 2 }}
            ariaLabelConfig={aria}
            onInit={() => {
              goHome(0)
              setReady(true)
            }}
            minZoom={MIN_ZOOM}
            maxZoom={1.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.5}
              color="var(--flow-dots)"
            />
            {minimap && (
              <MiniMap<CardNode>
                pannable
                zoomable
                ariaLabel={t("flowMinimap")}
                nodeColor={(node) => minimapColor(node.data.node)}
                nodeStrokeColor={(node) => minimapColor(node.data.node)}
                nodeStrokeWidth={36}
                nodeBorderRadius={12}
              />
            )}
            {frames.length > 0 && (
              <ViewportPortal>
                <Frames frames={frames} boxes={boxes} />
              </ViewportPortal>
            )}
            {children}
          </ReactFlow>
          {menu !== null && (
            <FlowQuickAdd
              items={palette}
              {...menu.place}
              context={afterText(nodes, menu.from, t)}
              onPick={pick}
              onClose={closeMenu}
            />
          )}
        </div>
      </ArrowScope>
    </FlowContext>
  )
}

const cardsOf = (
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
  positions: Record<string, XY>,
  selected: ReadonlySet<string>,
  edit: boolean,
  flashed: FlowFlash | null,
  /** The page keeps where I put a card; otherwise only a card that may go elsewhere is dragged. */
  placed: boolean,
) =>
  nodes.map(
    (node): CardNode => ({
      id: node.id,
      type: "card",
      position: positions[node.id] ?? { x: 0, y: 0 },
      data: {
        node,
        linked: exitsFrom(edges, node.id, "normal"),
        joined: exitsFrom(edges, node.id, "join"),
        ...(flashed?.ids.includes(node.id) === true ? { flash: flashed.key } : {}),
      },
      // Known from the geometry of the cards: xyflow has their size before measuring them.
      measured: { width: CARD_WIDTH, height: cardHeight(node) },
      selected: selected.has(node.id),
      draggable: edit && (placed || (node.deletable !== false && node.hasInput)),
      connectable: edit,
      deletable: edit && node.deletable !== false && node.hasInput,
      ariaLabel: node.mark === undefined ? node.label : `${node.label}, ${node.mark.label}`,
    }),
  )

const exitsFrom = (edges: ReadonlyArray<FlowEdge>, node: string, kind: "normal" | "join") =>
  edges.flatMap((edge) =>
    edge.source === node && (edge.kind ?? "normal") === kind ? [edge.exit] : [],
  )

/** The lines xyflow draws, from the edges of the page. Exported for its tests. */
export const linesOf = (
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
  positions: Record<string, XY>,
  edit: boolean,
  pointed: {
    readonly selected: string | null
    readonly hovered: string | null
    /** Whether a connection is made and removed by hand. */
    readonly connects: boolean
    /** What the "+" of a line that takes a card says; `null`: no "+". */
    readonly insert: ((from: string, to: string) => string) | null
  },
) => {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return edges.map((edge): LineEdge => {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    const tone = toneOf(edge, target?.status, edit)
    const editable = edit && pointed.connects && edge.kind !== "join"
    const exit = source?.exits.find((candidate) => candidate.id === edge.exit)
    const from =
      source !== undefined && source.exits.length > 1
        ? `${source.label} (${exit?.label ?? edge.exit})`
        : (source?.label ?? edge.source)
    const to = target?.label ?? edge.target
    return {
      id: edge.id,
      type: "line",
      source: edge.source,
      sourceHandle: edge.exit,
      target: edge.target,
      className: cx(edge.kind === "join" && "join", tone),
      animated: tone === "active",
      selected: edge.id === pointed.selected,
      selectable: editable,
      deletable: editable,
      focusable: editable,
      ariaLabel: `${from} → ${to}`,
      data: {
        edge,
        tone,
        hovered: edge.id === pointed.hovered,
        ...(edge.insert === true && pointed.insert !== null
          ? { insert: pointed.insert(from, to) }
          : {}),
        detour: detourOf(nodes, positions, edge),
      },
    }
  })
}

/**
 * The frames of the blocks, in the coordinates of the graph and under the cards: a line around
 * them and their label above, in words. The outer ones first, so that the inner ones lie on top.
 */
function Frames({
  frames,
  boxes,
}: {
  readonly frames: ReadonlyArray<FlowFrame>
  readonly boxes: Readonly<Record<string, Box>>
}) {
  const outerFirst = [...frames].sort((a, b) => b.nodes.length - a.nodes.length)
  return (
    <div className="daive-flow-frames pointer-events-none absolute inset-0">
      {outerFirst.map((frame) => {
        const box = boxes[frame.id]
        if (box === undefined) return null
        const Icon = frame.icon
        return (
          <div
            key={frame.id}
            data-flow-frame={frame.id}
            style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
            className={cx(
              "absolute rounded-2xl border border-dashed transition-colors",
              frame.selected === true
                ? "border-accent bg-accent-soft/40"
                : "border-strong bg-sunken/50",
            )}
          >
            <div className="flex h-7 items-center gap-1.5 px-3 text-small font-medium text-secondary">
              {Icon !== undefined && (
                <span
                  className={cx(
                    "flex size-4 shrink-0 items-center justify-center rounded [&>svg]:size-3",
                    TINT[frame.tint ?? "zinc"],
                  )}
                >
                  <Icon aria-hidden />
                </span>
              )}
              <span className="truncate">{frame.label}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Controls({ fit, tidyUp }: { readonly fit: () => void; readonly tidyUp?: () => void }) {
  const t = useT(ComponentsMessages)
  const flow = useReactFlow()
  return (
    <div className="pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-xl border border-default bg-raised p-1 shadow-sm">
      <ControlButton
        icon={ZoomOut}
        label={t("flowZoomOut")}
        onClick={() => void flow.zoomOut({ duration: 200 })}
      />
      <ControlButton
        icon={ZoomIn}
        label={t("flowZoomIn")}
        onClick={() => void flow.zoomIn({ duration: 200 })}
      />
      <ControlButton icon={Maximize} label={t("flowFit")} onClick={fit} />
      {tidyUp !== undefined && (
        <>
          <span className="mx-1 h-5 w-px bg-default" />
          <button
            type="button"
            onClick={tidyUp}
            title={t("flowTidyUpHelp")}
            className={cx(
              focusRing,
              "inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-body font-medium text-secondary transition hover:bg-hover hover:text-primary",
            )}
          >
            <Wand className="size-3.5" aria-hidden />
            {t("flowTidyUp")}
          </button>
        </>
      )}
    </div>
  )
}

function ControlButton({
  icon: Icon,
  label,
  onClick,
}: {
  readonly icon: LucideIcon
  readonly label: string
  readonly onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cx(
        focusRing,
        "flex size-7 items-center justify-center rounded-lg text-secondary transition hover:bg-hover hover:text-primary [&>svg]:size-4",
      )}
    >
      <Icon aria-hidden />
    </button>
  )
}

const toneOf = (edge: FlowEdge, target: FlowStatus | undefined, edit: boolean): LineTone => {
  if (edit) return "idle"
  if (edge.taken !== true) return "muted"
  return target === "running" ? "active" : "taken"
}

const MINIMAP: Record<FlowStatus, string> = {
  pending: "var(--daive-border)",
  running: "var(--daive-working-dot)",
  waiting: "var(--daive-waiting-dot)",
  done: "var(--daive-success-dot)",
  failed: "var(--daive-danger-dot)",
  stopped: "var(--daive-neutral-dot)",
  interrupted: "var(--daive-warning-dot)",
}

/** The tints that are names of others (`lime` is emerald…), for the minimap's plain colours. */
const TINT_VAR: Record<Tint, string> = {
  violet: "violet",
  sky: "sky",
  emerald: "emerald",
  amber: "amber",
  rose: "rose",
  fuchsia: "fuchsia",
  indigo: "indigo",
  blue: "blue",
  teal: "teal",
  orange: "orange",
  red: "red",
  pink: "pink",
  zinc: "zinc",
  lime: "emerald",
  aqua: "sky",
  lilac: "violet",
  stone: "zinc",
}

const minimapColor = (node: FlowNode) =>
  node.status === undefined ? `var(--daive-tint-${TINT_VAR[node.tint]}-fg)` : MINIMAP[node.status]

type ComponentsT = ReturnType<typeof useComponentsT>
const useComponentsT = () => useT(ComponentsMessages)

const afterText = (nodes: ReadonlyArray<FlowNode>, from: ExitRef, t: ComponentsT) => {
  const source = nodes.find((node) => node.id === from.source)
  if (source === undefined) return undefined
  const exit = source.exits.find((candidate) => candidate.id === from.exit)
  return source.exits.length > 1
    ? t("flowAfterExit", { node: source.label, exit: exit?.label ?? from.exit })
    : t("flowAfter", { node: source.label })
}

const clientPointOf = (event: MouseEvent | TouchEvent): XY => {
  const point = "changedTouches" in event ? event.changedTouches[0] : event
  return { x: point?.clientX ?? 0, y: point?.clientY ?? 0 }
}
