import { Handle, type Node, type NodeProps, Position, useUpdateNodeInternals } from "@xyflow/react"
import { Check, CirclePause, CircleSlash, Hand, type LucideIcon, Plus, X } from "lucide-react"
import { useEffect } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { DaiveLoader } from "../primitives/DaiveLoader.ts"
import { TINT, TONE_PILL } from "../primitives/tones.ts"
import { useFlow } from "./context.ts"
import { CARD_WIDTH, cardHeight, exitTop, INPUT_TOP } from "./layout.ts"
import type { FlowExit, FlowNode, FlowStatus } from "./model.ts"
import { STATUS_KEY } from "./status.ts"

export type CardNode = Node<
  {
    readonly node: FlowNode
    /** The exits that lead somewhere. */
    readonly linked: ReadonlyArray<string>
    /** The exits that end a parallel branch: a join leaves them. */
    readonly joined: ReadonlyArray<string>
    /** The key of the flash it shows: a new one flashes again. */
    readonly flash?: number
  },
  "card"
>

/** The border of a card, by what happens to it in a run. */
const FRAMES: Record<FlowStatus, string> = {
  pending: "border-dashed border-strong opacity-60",
  running: "border-working-line shadow-lg",
  waiting: "border-waiting-line shadow-lg",
  done: "border-success-line",
  failed: "border-danger-line",
  stopped: "border-strong",
  interrupted: "border-dashed border-warning-line",
}

const BADGES: Record<Exclude<FlowStatus, "pending">, { icon: LucideIcon; color: string }> = {
  running: { icon: DaiveLoader, color: "bg-working-dot [&>svg]:animate-rock" },
  waiting: { icon: Hand, color: "bg-waiting-dot" },
  done: { icon: Check, color: "bg-success-dot" },
  failed: { icon: X, color: "bg-danger-dot" },
  stopped: { icon: CircleSlash, color: "bg-neutral-dot" },
  interrupted: { icon: CirclePause, color: "bg-warning-dot" },
}

/** Sits on the top right corner of a card, cut out of the canvas. */
const corner =
  "absolute -top-2.5 -right-2.5 flex h-5 min-w-5 items-center justify-center rounded-full text-inverse ring-[3px] ring-canvas"

/**
 * A card on the canvas: its icon on its tint, its label and one line of summary, its input on the
 * left and one handle per exit on the right. In a run, its border and badge say where it is, and
 * its badge says it in words for screen readers. Its mark, on its top edge, says in words what
 * becomes of it (`kept`, `will run`).
 */
export function FlowCard({
  id,
  data: { node, linked, joined, flash },
  selected,
}: NodeProps<CardNode>) {
  const { mode } = useFlow()
  const t = useT(ComponentsMessages)
  const Icon = node.icon
  // In the editor, only while a try of what I edit runs.
  const status = node.status ?? (mode === "view" ? "pending" : undefined)
  const rows = node.exits.length > 1
  // xyflow measures the handles once: tell it when they change.
  const updateInternals = useUpdateNodeInternals()
  const shape = node.exits.map((exit) => exit.id).join(" ")
  useEffect(() => updateInternals(id), [id, shape, updateInternals])
  return (
    <div
      data-status={status}
      title={status === undefined ? undefined : t(STATUS_KEY[status])}
      style={{ width: CARD_WIDTH, height: cardHeight(node) }}
      className={cx(
        "group relative rounded-xl border shadow-xs transition-[border-color,box-shadow]",
        status === "failed" ? "bg-danger-soft" : "bg-raised",
        node.shape === "start" && "rounded-l-[28px]",
        node.shape === "end" && "rounded-r-[28px]",
        status === undefined
          ? selected
            ? "border-primary"
            : "border-default hover:shadow-md"
          : FRAMES[status],
        selected && "ring-4 ring-accent-soft",
      )}
    >
      {status === "waiting" && (
        <span className="pointer-events-none absolute -inset-1.5 animate-pulse rounded-[18px] ring-2 ring-waiting-line motion-reduce:animate-none" />
      )}
      {flash !== undefined && (
        <span
          key={flash}
          className={cx(
            "daive-flow-flash pointer-events-none absolute -inset-1.5 rounded-[18px]",
            node.shape === "start" && "rounded-l-[34px]",
            node.shape === "end" && "rounded-r-[34px]",
          )}
        />
      )}
      <div
        className={cx(
          "flex h-16 items-center gap-3 pr-3",
          node.shape === "start" ? "pl-4" : "pl-3",
        )}
      >
        <span
          className={cx(
            "flex size-9 shrink-0 items-center justify-center rounded-lg [&>svg]:size-[18px]",
            TINT[node.tint],
            status === "pending" && "grayscale",
          )}
        >
          <Icon aria-hidden />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span title={node.label} className="block truncate text-body font-semibold text-primary">
            {node.label}
          </span>
          {node.summary !== undefined && node.summary !== "" && (
            <span
              title={node.summary}
              className="mt-0.5 block truncate font-mono text-small text-secondary"
            >
              {node.summary}
            </span>
          )}
        </span>
      </div>
      {rows && (
        <div className="border-t border-subtle py-1">
          {node.exits.map((exit) => (
            <div
              key={exit.id}
              className="flex h-6 items-center justify-end truncate pr-4 pl-3 text-small font-medium text-secondary"
            >
              {exit.label ?? exit.id}
            </div>
          ))}
        </div>
      )}
      {node.hasInput && (
        <Handle
          type="target"
          position={Position.Left}
          isConnectableStart={false}
          style={{ top: INPUT_TOP }}
        />
      )}
      {node.exits.map((exit, index) => (
        <Exit
          key={exit.id}
          node={node}
          exit={exit}
          top={exitTop(node, index)}
          linked={linked.includes(exit.id)}
          joined={joined.includes(exit.id)}
        />
      ))}
      {node.mark !== undefined && (
        <span
          title={node.mark.label}
          className={cx(
            "pointer-events-none absolute -top-2.5 left-3 flex h-5 max-w-[calc(100%-3rem)] items-center truncate rounded-full px-2 text-caption font-medium ring-1 ring-inset outline-3 outline-canvas",
            TONE_PILL[node.mark.tone],
          )}
        >
          <span className="truncate">{node.mark.label}</span>
        </span>
      )}
      {status === "running" && <Progress />}
      {status !== undefined && status !== "pending" && <StatusBadge status={status} />}
      {status === undefined && (node.issues ?? 0) > 0 && (
        <span
          title={t("issues", { n: node.issues ?? 0 })}
          className={cx(corner, "bg-danger-dot px-1.5 text-caption font-semibold tabular-nums")}
        >
          {node.issues}
        </span>
      )}
    </div>
  )
}

/**
 * The handle of an exit; in the editor, a "+" after it adds a card there. The "+" of an exit
 * that already has a line out of it shows on hover or focus only.
 */
function Exit({
  node,
  exit,
  top,
  linked,
  joined,
}: {
  node: FlowNode
  exit: FlowExit
  top: number
  linked: boolean
  joined: boolean
}) {
  const { mode, quickAdd } = useFlow()
  const t = useT(ComponentsMessages)
  const label =
    node.exits.length > 1
      ? t("flowAddAfterExit", { node: node.label, exit: exit.label ?? exit.id })
      : t("flowAddAfter", { node: node.label })
  return (
    <>
      <Handle type="source" id={exit.id} position={Position.Right} style={{ top }} />
      {mode === "edit" && quickAdd !== null && (!linked || exit.multiple === true) && (
        <div
          // After the handle, which sticks out of the card by half its width: it stays draggable.
          style={{ top, left: "calc(100% + 6px)" }}
          className={cx(
            "nodrag nopan pointer-events-none absolute flex -translate-y-1/2 items-center",
            (linked || joined) &&
              "opacity-0 transition group-hover:opacity-100 focus-within:opacity-100",
          )}
        >
          <span className="h-px w-4 bg-strong" />
          <button
            type="button"
            data-exit={exit.id}
            aria-label={label}
            title={label}
            onClick={(event) => {
              // Adding after a card does not select it.
              event.stopPropagation()
              quickAdd(
                { source: node.id, exit: exit.id },
                event.currentTarget.getBoundingClientRect(),
              )
            }}
            className={cx(
              focusRing,
              "pointer-events-auto flex size-5 items-center justify-center rounded-md border border-control bg-raised text-secondary shadow-xs transition hover:border-primary hover:bg-accent-soft hover:text-accent",
            )}
          >
            <Plus className="size-3" strokeWidth={2.5} />
          </button>
        </div>
      )}
    </>
  )
}

function StatusBadge({ status }: { status: Exclude<FlowStatus, "pending"> }) {
  const t = useT(ComponentsMessages)
  const { icon: Icon, color } = BADGES[status]
  return (
    <span role="img" aria-label={t(STATUS_KEY[status])} className={cx(corner, color)}>
      <Icon className="size-3" strokeWidth={3} />
    </span>
  )
}

/** A light sweeping along the bottom of a card while it runs. */
function Progress() {
  return (
    <span className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full">
      <span className="daive-flow-sweep block h-full w-1/3 rounded-full bg-working-dot" />
    </span>
  )
}
