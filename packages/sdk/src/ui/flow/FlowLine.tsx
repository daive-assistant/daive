import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
} from "@xyflow/react"
import { Plus, X } from "lucide-react"
import { type CSSProperties, createContext, useContext } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { useFlow } from "./context.ts"
import type { FlowEdge, XY } from "./model.ts"

/**
 * The colour of an edge: `idle` in the editor; in a run, `taken` where the path went, `active`
 * into a card that runs, `muted` elsewhere. A join is dashed besides.
 */
export type LineTone = "idle" | "taken" | "active" | "muted" | "selected"

const LINE_TONES: ReadonlyArray<LineTone> = ["idle", "taken", "active", "muted", "selected"]

export type LineEdge = Edge<
  {
    readonly edge: FlowEdge
    readonly tone: LineTone
    readonly hovered: boolean
    /** What its "+" says, when a card can be put in its middle. */
    readonly insert?: string | undefined
    /** The height at which it goes around the cards in its way: see `detourOf`. */
    readonly detour: number | undefined
  },
  "line"
>

const WIDTHS: Record<LineTone, number> = {
  idle: 1.5,
  taken: 2,
  active: 2,
  muted: 1.5,
  selected: 2,
}

/** The id of the arrow drawn at the end of an edge of `tone`: see `ArrowMarkers`. */
const arrowId = (scope: string, tone: LineTone) => `daive-flow-arrow-${scope}-${tone}`

const toward = (from: XY, to: XY, distance: number): XY => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return {
    x: from.x + ((to.x - from.x) * distance) / length,
    y: from.y + ((to.y - from.y) * distance) / length,
  }
}

/** A path through `points`, its corners rounded. */
const roundedPath = (points: ReadonlyArray<XY>, radius: number) =>
  points
    .map((point, index) => {
      const before = points[index - 1]
      const after = points[index + 1]
      if (before === undefined) return `M ${point.x} ${point.y}`
      if (after === undefined) return `L ${point.x} ${point.y}`
      const round = Math.min(
        radius,
        Math.hypot(point.x - before.x, point.y - before.y) / 2,
        Math.hypot(after.x - point.x, after.y - point.y) / 2,
      )
      const start = toward(point, before, round)
      const end = toward(point, after, round)
      return `L ${start.x} ${start.y} Q ${point.x} ${point.y} ${end.x} ${end.y}`
    })
    .join(" ")

/** Out of the exit, along `detour` past the cards in the way, into the input. */
const detourPath = (
  {
    sourceX,
    sourceY,
    targetX,
    targetY,
  }: { [K in "sourceX" | "sourceY" | "targetX" | "targetY"]: number },
  detour: number,
): [path: string, labelX: number, labelY: number] => [
  roundedPath(
    [
      { x: sourceX, y: sourceY },
      { x: sourceX + 20, y: sourceY },
      { x: sourceX + 20, y: detour },
      { x: targetX - 20, y: detour },
      { x: targetX - 20, y: targetY },
      { x: targetX, y: targetY },
    ],
    14,
  ),
  (sourceX + targetX) / 2,
  detour,
]

/**
 * A connection: a curve from an exit to a card, or a path around the cards in its way. In the
 * editor, hovering it offers to remove it; one that takes a card has a "+" in its middle.
 */
export function FlowLine({
  id,
  data,
  selected,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
}: EdgeProps<LineEdge>) {
  const { mode, disconnect, insert, hoverEdge, scope } = { ...useFlow(), scope: useArrowScope() }
  const t = useT(ComponentsMessages)
  const position = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }
  const [path, labelX, labelY] =
    data?.detour === undefined ? getBezierPath(position) : detourPath(position, data.detour)
  const join = data?.edge.kind === "join"
  const removable = mode === "edit" && disconnect !== null && data !== undefined && !join
  const tone: LineTone =
    selected === true || (removable && data.hovered) ? "selected" : (data?.tone ?? "idle")
  const insertLabel = insert === null ? undefined : data?.insert
  const removing = removable && (data.hovered || selected === true)
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={`url(#${arrowId(scope, tone)})`}
        interactionWidth={18}
        style={
          {
            "--xy-edge-stroke": `var(--flow-edge-${tone})`,
            "--xy-edge-stroke-width": WIDTHS[tone],
            ...(join ? { strokeDasharray: "5 5" } : {}),
          } as CSSProperties
        }
      />
      {insertLabel !== undefined && data !== undefined && (
        <EdgeLabelRenderer>
          <button
            type="button"
            data-insert={data.edge.id}
            aria-label={insertLabel}
            title={insertLabel}
            onClick={(event) => insert?.(data.edge, event.currentTarget.getBoundingClientRect())}
            onMouseEnter={() => hoverEdge(id)}
            onMouseLeave={() => hoverEdge(null)}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className={cx(
              focusRing,
              "nodrag nopan pointer-events-auto absolute flex size-5 items-center justify-center rounded-md border border-control bg-raised text-secondary shadow-xs transition hover:border-primary hover:bg-accent-soft hover:text-accent",
            )}
          >
            <Plus className="size-3" strokeWidth={2.5} aria-hidden />
          </button>
        </EdgeLabelRenderer>
      )}
      {removing && (
        <EdgeLabelRenderer>
          <button
            type="button"
            aria-label={t("flowDisconnect")}
            title={t("flowDisconnect")}
            onClick={() => disconnect?.(data.edge)}
            onMouseEnter={() => hoverEdge(id)}
            onMouseLeave={() => hoverEdge(null)}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX + (insertLabel === undefined ? 0 : 28)}px, ${labelY}px)`,
            }}
            className={cx(
              focusRing,
              "nodrag nopan pointer-events-auto absolute flex size-6 items-center justify-center rounded-full border border-default bg-raised text-secondary shadow-sm transition hover:border-danger-line hover:bg-danger-soft hover:text-danger",
            )}
          >
            <X className="size-3.5" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

/** Each canvas names its markers apart, so that two canvases on a page keep their own. */
export const ArrowScope = createContext("main")
const useArrowScope = () => useContext(ArrowScope)

/** The arrows at the end of the edges, one per tone, coloured like them. */
export function ArrowMarkers({ scope }: { scope: string }) {
  return (
    <svg aria-hidden className="absolute size-0">
      <defs>
        {LINE_TONES.map((tone) => (
          <marker
            key={tone}
            id={arrowId(scope, tone)}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="10"
            markerHeight="10"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" style={{ fill: `var(--flow-edge-${tone})` }} />
          </marker>
        ))}
      </defs>
    </svg>
  )
}
