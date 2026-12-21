import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { readStored, writeStored } from "../internal/storage.ts"
import { ComponentsMessages } from "../messages.ts"
import {
  controlledPane,
  coveringPane,
  fittedSizes,
  initialSizes,
  type PaneRule,
  resizePane,
  sizesOf,
} from "./split.ts"

export interface SplitPaneItem extends PaneRule {
  /** What the pane holds, for the handle's name ("Files"). */
  readonly label?: string | undefined
  /**
   * Held at this size (px) instead of its own, with no handle to move it: a panel folded to its
   * rail while the pane stays where it is, so that what the other panes hold is not remounted.
   */
  readonly collapsed?: number | undefined
  readonly children: ReactNode
}

export interface SplitPaneProps {
  /** Its sizes are kept on this machine under `daive.split.<id>`. */
  readonly id: string
  /** `horizontal`: panes side by side; `vertical`: stacked. */
  readonly orientation?: "horizontal" | "vertical" | undefined
  /**
   * Exactly one pane fills (`default: "fill"`); the others have a size in px. A pane's size is kept
   * by its id: a pane whose id changes takes the size kept for the new one, else its default.
   */
  readonly panes: ReadonlyArray<SplitPaneItem>
  /**
   * Below this width of the split, px, a pane that is not the filling one covers it when open,
   * with no handle; the filling one stays mounted underneath. Horizontal splits only.
   */
  readonly cover?: number | undefined
  readonly className?: string | undefined
}

const STEP = 10
const BIG_STEP = 50

/**
 * Panes with draggable handles: a 1 px line in a 6 px grip, arrows move it by 10 px
 * (Shift: 50), Home and End go to the bounds, a double click restores the default. Narrower than
 * `cover`, an open fixed pane lies over the filling one instead.
 */
export const SplitPane = ({
  id,
  orientation = "horizontal",
  panes,
  cover,
  className,
}: SplitPaneProps) => {
  const t = useT(ComponentsMessages)
  const key = `daive.split.${id}`
  const ownId = useId()
  const container = useRef<HTMLDivElement | null>(null)
  const [extent, setExtent] = useState<number | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [kept, setSizes] = useState(() => {
    const stored = parseStored(readStored(key))
    return { ...stored, ...initialSizes(panes, stored) }
  })
  const sizes = sizesOf(panes, kept)
  const horizontal = orientation === "horizontal"

  useEffect(() => {
    const node = container.current
    if (node === null || typeof ResizeObserver === "undefined") return
    const measure = () => setExtent(horizontal ? node.clientWidth : node.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [horizontal])

  const commit = (next: Readonly<Record<string, number>>) => {
    setSizes(next)
    writeStored(key, JSON.stringify(next))
  }
  const move = (handle: number, delta: number, from = sizes) =>
    resizePane({ panes, sizes: from, handle, delta, container: extent })

  const onPointerDown = (event: PointerEvent<HTMLDivElement>, handle: number) => {
    if (event.button !== 0) return
    event.preventDefault()
    const start = horizontal ? event.clientX : event.clientY
    const from = sizes
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    setDragging(handle)
    const onMove = (moved: globalThis.PointerEvent) => {
      const at = horizontal ? moved.clientX : moved.clientY
      setSizes(move(handle, at - start, from))
    }
    const onUp = () => {
      target.removeEventListener("pointermove", onMove)
      target.removeEventListener("pointerup", onUp)
      target.removeEventListener("pointercancel", onUp)
      setDragging(null)
      setSizes((latest) => {
        writeStored(key, JSON.stringify(latest))
        return latest
      })
    }
    target.addEventListener("pointermove", onMove)
    target.addEventListener("pointerup", onUp)
    target.addEventListener("pointercancel", onUp)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, handle: number) => {
    const step = event.shiftKey ? BIG_STEP : STEP
    const less = horizontal ? "ArrowLeft" : "ArrowUp"
    const more = horizontal ? "ArrowRight" : "ArrowDown"
    if (event.key === less || event.key === more) {
      event.preventDefault()
      commit(move(handle, event.key === more ? step : -step))
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const big = event.key === "End" ? 100_000 : -100_000
      commit(move(handle, big))
    }
  }

  const reset = (handle: number) => {
    const index = controlledPane(panes, handle)
    const pane = index === null ? undefined : panes[index]
    if (pane === undefined || pane.default === "fill") return
    commit({ ...sizes, [pane.id]: pane.default })
  }

  const held = Object.fromEntries(
    panes.flatMap((pane) => (pane.collapsed === undefined ? [] : [[pane.id, pane.collapsed]])),
  )
  const shown = fittedSizes(panes, sizes, held, extent)
  const covering = horizontal ? coveringPane(panes, held, cover, extent) : null

  return (
    <div
      ref={container}
      className={cx(
        "relative flex min-h-0 min-w-0",
        horizontal ? "flex-row" : "flex-col",
        dragging !== null &&
          (horizontal ? "cursor-col-resize select-none" : "cursor-row-resize select-none"),
        className,
      )}
    >
      {panes.map((pane, index) => {
        const fill = pane.default === "fill"
        const size = shown[pane.id]
        const paneId = `${ownId}-${pane.id}`
        const controlled = controlledPane(panes, index)
        const handlePane = controlled === null ? undefined : panes[controlled]
        const handleSize = handlePane === undefined ? undefined : shown[handlePane.id]
        // The same node either way: what it holds is never remounted when it starts covering.
        const covers = covering === pane.id
        return (
          <div key={pane.id} className="contents">
            <div
              id={paneId}
              data-covering={covers ? "" : undefined}
              className={cx(
                "min-h-0 min-w-0 overflow-hidden",
                covers ? "absolute inset-0 z-20" : "relative",
                fill ? "flex-1" : "shrink-0",
              )}
              style={
                covers
                  ? undefined
                  : fill
                    ? horizontal
                      ? { minWidth: pane.min }
                      : { minHeight: pane.min }
                    : horizontal
                      ? { width: size }
                      : { height: size }
              }
            >
              {pane.children}
            </div>
            {index === panes.length - 1 ||
            handlePane === undefined ||
            handlePane.collapsed !== undefined ||
            covering === handlePane.id ? null : (
              // biome-ignore lint/a11y/useSemanticElements: a focusable window splitter (WAI-ARIA), not a thematic break.
              <div
                role="separator"
                tabIndex={0}
                aria-orientation={horizontal ? "vertical" : "horizontal"}
                aria-controls={`${ownId}-${handlePane.id}`}
                aria-valuenow={handleSize}
                aria-valuemin={handlePane.min}
                aria-valuemax={handlePane.max ?? extent ?? undefined}
                aria-label={
                  handlePane.label === undefined
                    ? t("resize")
                    : t("resizePane", { pane: handlePane.label })
                }
                data-dragging={dragging === index ? "" : undefined}
                onPointerDown={(event) => onPointerDown(event, index)}
                onKeyDown={(event) => onKeyDown(event, index)}
                onDoubleClick={() => reset(index)}
                className={cx(
                  "group/handle relative z-10 flex shrink-0 touch-none items-center justify-center outline-hidden",
                  horizontal
                    ? "-mx-[3px] w-1.5 cursor-col-resize"
                    : "-my-[3px] h-1.5 cursor-row-resize",
                )}
              >
                <span
                  aria-hidden
                  className={cx(
                    "bg-subtle transition-colors duration-fast",
                    "group-hover/handle:bg-strong group-data-dragging/handle:bg-strong",
                    "group-focus-visible/handle:bg-focus",
                    horizontal
                      ? "h-full w-px group-focus-visible/handle:w-0.5"
                      : "h-px w-full group-focus-visible/handle:h-0.5",
                  )}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

const parseStored = (raw: string | null): Readonly<Record<string, number>> | null => {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isFinite(entry[1]),
      ),
    )
  } catch {
    return null
  }
}
