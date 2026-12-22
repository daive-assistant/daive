import { LocateFixed, Waypoints, ZoomIn, ZoomOut } from "lucide-react"
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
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
import { EmptyState } from "../layout/EmptyState.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { LucideIcon, Tint, Tone } from "../types.ts"
import { NODE_RADIUS, placeByForce } from "./layout.ts"
import {
  type Direction,
  fitView,
  GRAPH_MAX_NODES,
  type GraphEdge,
  type GraphLegendItem,
  type GraphNode,
  type GraphShape,
  isOverCap,
  neighboursOf,
  shownGraph,
  stepToward,
  type View,
  type XY,
  zoomAround,
} from "./model.ts"

export interface GraphCanvasProps {
  readonly nodes: ReadonlyArray<GraphNode>
  readonly edges: ReadonlyArray<GraphEdge>
  /** What the canvas is, for screen readers: "Notes graph". */
  readonly label: string
  /** A node to draw around: only the nodes within `depth` links of it are shown, it stands out. */
  readonly focus?: string | null | undefined
  /** With `focus`, how many links away (default 1). */
  readonly depth?: number | undefined
  /** A click or Enter on a node. */
  readonly onOpen: (id: string) => void
  /** The shapes and what they mean, in a corner. */
  readonly legend?: ReadonlyArray<GraphLegendItem> | undefined
  /** Beyond it, nothing is drawn and the canvas says so (500 by default). */
  readonly max?: number | undefined
  /** Smaller controls and no legend: a note's local graph, beside its text. */
  readonly compact?: boolean | undefined
  readonly className?: string | undefined
}

/** The tints that are names of others (`lime` is emerald…). */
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

const MARK_CLASS: Record<Tone, string> = {
  neutral: "text-secondary",
  working: "text-accent",
  waiting: "text-waiting",
  warning: "text-warning",
  success: "text-success",
  danger: "text-danger",
  info: "text-info",
}

/** A shape of radius `r` around (0, 0). */
/**
 * What a pointer can hit on a node: its shape and its label, with the gap between them, so that a
 * click on the label, or between it and the shape, opens the node too.
 */
const HitArea = ({
  size,
  label,
  scale,
}: {
  readonly size: number
  readonly label: string | null
  readonly scale: number
}) => {
  const width = Math.max(size * 2, label === null ? 0 : (label.length * 6.5) / scale)
  const bottom = label === null ? size : size + 17 / scale
  return (
    <rect
      x={-width / 2}
      y={-size}
      width={width}
      height={size + bottom}
      fill="transparent"
      aria-hidden
    />
  )
}

export const ShapePath = ({
  shape,
  r,
  className,
  style,
  dashed,
}: {
  readonly shape: GraphShape
  readonly r: number
  readonly className?: string
  readonly style?: CSSProperties
  readonly dashed?: boolean
}) => {
  const common = {
    className,
    style,
    strokeWidth: 1.5,
    strokeDasharray: dashed === true ? "3 2" : undefined,
    vectorEffect: "non-scaling-stroke" as const,
  }
  switch (shape) {
    case "circle":
      return <circle r={r} {...common} />
    case "square":
      return (
        <rect x={-r * 0.85} y={-r * 0.85} width={r * 1.7} height={r * 1.7} rx={2} {...common} />
      )
    case "diamond":
      return (
        <polygon points={`0,${-r * 1.15} ${r * 1.15},0 0,${r * 1.15} ${-r * 1.15},0`} {...common} />
      )
    case "triangle":
      return <polygon points={`0,${-r * 1.15} ${r},${r * 0.75} ${-r},${r * 0.75}`} {...common} />
    case "hexagon": {
      const points = Array.from({ length: 6 }, (_, i) => {
        const angle = (Math.PI / 3) * i
        return `${(Math.cos(angle) * r).toFixed(2)},${(Math.sin(angle) * r).toFixed(2)}`
      })
      return <polygon points={points.join(" ")} {...common} />
    }
  }
}

const LABEL_MAX = 32
const shortLabel = (label: string) =>
  label.length <= LABEL_MAX ? label : `${label.slice(0, LABEL_MAX - 1).trimEnd()}…`

const KEY_DIRECTION: Partial<Record<string, Direction>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

/**
 * A graph of things linked to each other: nodes placed by force, drawn in
 * SVG with the theme's tokens. Pan by dragging the background, zoom with the wheel or the buttons,
 * "Recenter" fits it again. A node is a button: Tab reaches the graph, the arrows go from a
 * node to its neighbours, Enter opens it; hovering or focusing a node dims what is not linked to
 * it. A shape tells a kind, a dashed line a thing that does not exist yet, a mark its words:
 * never a tint alone. The graph is never the only way to something: the page lists it too.
 */
export const GraphCanvas = ({
  nodes,
  edges,
  label,
  focus = null,
  depth = 1,
  onOpen,
  legend,
  max = GRAPH_MAX_NODES,
  compact = false,
  className,
}: GraphCanvasProps) => {
  const t = useT(ComponentsMessages)
  const helpId = useId()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const shown = useMemo(() => shownGraph(nodes, edges, focus, depth), [nodes, edges, focus, depth])
  const over = isOverCap(shown.nodes.length, max)
  // The placement changes only when what is drawn changes, not on every new array of the same.
  const signature = useMemo(
    () =>
      `${shown.nodes.map((node) => node.id).join(",")}|${shown.edges
        .map((edge) => `${edge.source}-${edge.target}`)
        .join(",")}`,
    [shown],
  )
  const placedRef = useRef<ReadonlyMap<string, XY>>(new Map())
  // Placed again only when the signature changes, starting from where the nodes were.
  const positions = useMemo(() => {
    if (over) return new Map<string, XY>()
    const placed = placeByForce(shown.nodes, shown.edges, placedRef.current)
    placedRef.current = placed
    return placed
  }, [signature, over])
  const neighbours = useMemo(() => neighboursOf(shown.edges), [shown.edges])
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 })
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [current, setCurrent] = useState<string | null>(focus)
  const nodeRefs = useRef(new Map<string, SVGGElement>())

  useLayoutEffect(() => {
    const element = box.current
    if (element === null) return
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const recenter = useCallback(() => {
    setView(
      compact
        ? fitView([...positions.values()], size.width, size.height, 72, 52, 1.1)
        : fitView([...positions.values()], size.width, size.height, 96, 60),
    )
  }, [positions, size.width, size.height, compact])

  // Fitted again when what is drawn changes or the box takes its size.
  useEffect(() => {
    recenter()
  }, [recenter])

  // The tabbable node: the focus node, else the first one; kept while it is drawn.
  const tabbable =
    current !== null && positions.has(current) ? current : (shown.nodes[0]?.id ?? null)

  // The wheel zooms around the pointer; a passive listener could not keep the page from scrolling.
  useEffect(() => {
    const element = box.current
    if (element === null) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const factor = Math.exp(-event.deltaY * 0.0015)
      setView((now) =>
        zoomAround(now, factor, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
      )
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [])

  const drag = useRef<{ readonly x: number; readonly y: number; readonly view: View } | null>(null)
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if ((event.target as Element).closest("[data-graph-node]") !== null) return
    drag.current = { x: event.clientX, y: event.clientY, view }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const start = drag.current
    if (start === null) return
    setView({
      ...start.view,
      x: start.view.x + event.clientX - start.x,
      y: start.view.y + event.clientY - start.y,
    })
  }
  const onPointerUp = () => {
    drag.current = null
  }

  /** Brings a node into the box when it is out of it, as the keyboard reaches it. */
  const reveal = (id: string) => {
    const at = positions.get(id)
    if (at === undefined) return
    const x = view.x + at.x * view.scale
    const y = view.y + at.y * view.scale
    const margin = 40
    if (x > margin && x < size.width - margin && y > margin && y < size.height - margin) return
    setView({
      ...view,
      x: size.width / 2 - at.x * view.scale,
      y: size.height / 2 - at.y * view.scale,
    })
  }

  const onNodeKey = (id: string) => (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      onOpen(id)
      return
    }
    const direction = KEY_DIRECTION[event.key]
    if (direction === undefined) return
    event.preventDefault()
    const next = stepToward(id, direction, positions, neighbours)
    if (next === null) return
    setCurrent(next)
    reveal(next)
    nodeRefs.current.get(next)?.focus()
  }

  const active = hovered ?? focused
  const lit = active === null ? null : new Set([active, ...(neighbours.get(active) ?? [])])

  if (shown.nodes.length === 0) {
    return (
      <div className={cx("flex h-full items-center justify-center", className)}>
        <EmptyState icon={Waypoints} title={t("graphEmpty")} size="section" />
      </div>
    )
  }
  if (over) {
    return (
      <div className={cx("flex h-full items-center justify-center", className)}>
        <EmptyState
          icon={Waypoints}
          title={t("graphTooMany", { count: shown.nodes.length, max })}
          description={t("graphTooManyHelp")}
          size="section"
        />
      </div>
    )
  }

  const r = compact ? NODE_RADIUS * 0.8 : NODE_RADIUS
  // Every label when there is room for them; else the focus's, and the active node's (with its
  // neighbours', on a full canvas: a compact one is too small for a group of them).
  const showLabels = compact ? view.scale >= 0.9 : view.scale >= 0.7 || shown.nodes.length <= 40
  const labelled = (id: string) =>
    showLabels || id === focus || id === active || (!compact && lit?.has(id) === true)
  return (
    <div
      ref={box}
      className={cx(
        "relative h-full min-h-48 w-full overflow-hidden rounded-xl border border-default bg-surface",
        className,
      )}
    >
      <p id={helpId} className="sr-only">
        {t("graphHelp")}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: an SVG cannot be a fieldset. */}
      <svg
        role="group"
        aria-label={label}
        aria-describedby={helpId}
        className="block h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <g aria-hidden>
            {shown.edges.map((edge) => {
              const from = positions.get(edge.source)
              const to = positions.get(edge.target)
              if (from === undefined || to === undefined) return null
              const dim = lit !== null && !(lit.has(edge.source) && lit.has(edge.target))
              const strong = lit !== null && !dim
              return (
                <line
                  key={`${edge.source}-${edge.target}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={strong ? 1.6 : 1}
                  style={{
                    stroke: strong ? "var(--daive-text-tertiary)" : "var(--daive-border-strong)",
                    opacity: dim ? 0.2 : 1,
                  }}
                />
              )
            })}
          </g>
          {shown.nodes.map((node) => {
            const at = positions.get(node.id)
            if (at === undefined) return null
            const tint = TINT_VAR[node.tint ?? "zinc"]
            const dim = lit !== null && !lit.has(node.id)
            const isFocus = node.id === focus
            const isActive = node.id === focused
            const words = [node.label, node.description, node.mark?.label]
              .filter((word): word is string => word !== undefined && word !== "")
              .join(", ")
            const size = isFocus ? r * 1.4 : r
            return (
              // biome-ignore lint/a11y/useSemanticElements: an SVG node cannot be a <button>.
              <g
                key={node.id}
                ref={(element) => {
                  if (element === null) nodeRefs.current.delete(node.id)
                  else nodeRefs.current.set(node.id, element)
                }}
                data-graph-node={node.id}
                role="button"
                tabIndex={node.id === tabbable ? 0 : -1}
                aria-label={words}
                transform={`translate(${at.x} ${at.y})`}
                className="cursor-pointer outline-none"
                style={{ opacity: dim ? 0.25 : 1 }}
                onClick={() => onOpen(node.id)}
                onKeyDown={onNodeKey(node.id)}
                onFocus={() => {
                  setFocused(node.id)
                  setCurrent(node.id)
                }}
                onBlur={() => setFocused(null)}
                onPointerEnter={() => setHovered(node.id)}
                onPointerLeave={() => setHovered(null)}
              >
                <title>{words}</title>
                {isActive ? (
                  <circle
                    r={size + 5}
                    fill="none"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                    style={{ stroke: "var(--daive-focus)" }}
                  />
                ) : null}
                <HitArea
                  size={size}
                  label={labelled(node.id) ? shortLabel(node.label) : null}
                  scale={view.scale}
                />
                <ShapePath
                  shape={node.shape ?? "circle"}
                  r={size}
                  dashed={node.dashed === true}
                  style={{
                    fill:
                      node.dashed === true ? "var(--daive-surface)" : `var(--daive-tint-${tint})`,
                    stroke: `var(--daive-tint-${tint}-fg)`,
                  }}
                />
                {node.mark === undefined ? null : (
                  <Mark mark={node.mark} x={size * 0.8} y={-size * 1.9} />
                )}
                {labelled(node.id) ? (
                  // The same size on screen whatever the zoom: 11 px, under the node.
                  <text
                    y={size + 13 / view.scale}
                    textAnchor="middle"
                    fontSize={11 / view.scale}
                    className={isFocus ? "font-semibold" : undefined}
                    style={{
                      fill: isFocus ? "var(--daive-text-primary)" : "var(--daive-text-secondary)",
                      paintOrder: "stroke",
                      stroke: "var(--daive-surface)",
                      strokeWidth: 3 / view.scale,
                      strokeLinejoin: "round",
                    }}
                  >
                    {shortLabel(node.label)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </g>
      </svg>
      <Controls
        compact={compact}
        zoom={(factor) =>
          setView((now) => zoomAround(now, factor, { x: size.width / 2, y: size.height / 2 }))
        }
        recenter={recenter}
      />
      {legend === undefined || legend.length === 0 || compact ? null : <Legend items={legend} />}
    </div>
  )
}

const Mark = ({
  mark,
  x,
  y,
}: {
  readonly mark: NonNullable<GraphNode["mark"]>
  readonly x: number
  readonly y: number
}) => {
  const Icon: LucideIcon = mark.icon
  return (
    <g
      transform={`translate(${x} ${y})`}
      aria-hidden
      className={MARK_CLASS[mark.tone ?? "warning"]}
    >
      <circle cx={6} cy={6} r={7} style={{ fill: "var(--daive-surface)" }} />
      <Icon aria-hidden className="size-3" />
    </g>
  )
}

function Controls({
  compact,
  zoom,
  recenter,
}: {
  readonly compact: boolean
  readonly zoom: (factor: number) => void
  readonly recenter: () => void
}) {
  const t = useT(ComponentsMessages)
  return (
    <div
      className={cx(
        "absolute bottom-2 left-2 z-10 flex items-center gap-0.5 rounded-xl border border-default bg-raised shadow-sm",
        compact ? "p-0.5" : "p-1",
      )}
    >
      <ControlButton icon={ZoomOut} label={t("flowZoomOut")} onClick={() => zoom(1 / 1.3)} />
      <ControlButton icon={ZoomIn} label={t("flowZoomIn")} onClick={() => zoom(1.3)} />
      <ControlButton icon={LocateFixed} label={t("graphRecenter")} onClick={recenter} />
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

/** The shapes and their words, as the canvas draws them. */
export const Legend = ({ items }: { readonly items: ReadonlyArray<GraphLegendItem> }) => {
  const t = useT(ComponentsMessages)
  return (
    <ul
      aria-label={t("graphLegend")}
      className="absolute right-2 bottom-2 z-10 flex max-w-[60%] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-default bg-raised px-2.5 py-1.5 text-small text-secondary shadow-sm"
    >
      {items.map((item) => (
        <li
          key={`${item.shape}:${item.dashed === true}:${item.label}`}
          className="flex items-center gap-1.5"
        >
          <svg aria-hidden width={14} height={14} viewBox="-8 -8 16 16" className="shrink-0">
            <ShapePath
              shape={item.shape}
              r={5.5}
              dashed={item.dashed === true}
              style={{
                fill: item.dashed === true ? "var(--daive-surface)" : "var(--daive-tint-zinc)",
                stroke: "var(--daive-tint-zinc-fg)",
              }}
            />
          </svg>
          {item.label}
        </li>
      ))}
    </ul>
  )
}
