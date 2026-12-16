import { ScrollArea as RadixScrollArea } from "radix-ui"
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"

export interface ScrollAreaProps {
  readonly children: ReactNode
  /** Which way it scrolls. */
  readonly orientation?: "vertical" | "horizontal" | "both" | undefined
  /** Soft edges where more content hides above or below. */
  readonly fades?: boolean | undefined
  /** Names the scrolling region: it becomes focusable, so that the keyboard can scroll it. */
  readonly "aria-label"?: string | undefined
  readonly className?: string | undefined
  readonly viewportClassName?: string | undefined
  readonly style?: CSSProperties | undefined
}

const FADE = 24

/**
 * A pane that scrolls with thin scrollbars over its content (Radix), shown while scrolling or
 * hovering. Fill pages give one to each pane.
 */
export const ScrollArea = ({
  children,
  orientation = "vertical",
  fades = false,
  className,
  viewportClassName,
  style,
  ...aria
}: ScrollAreaProps) => {
  const viewport = useRef<HTMLDivElement | null>(null)
  const [edges, setEdges] = useState({ top: false, bottom: false })
  const measure = useCallback(() => {
    const node = viewport.current
    if (node === null || !fades) return
    const top = node.scrollTop > 1
    const bottom = node.scrollTop + node.clientHeight < node.scrollHeight - 1
    setEdges((previous) =>
      previous.top === top && previous.bottom === bottom ? previous : { top, bottom },
    )
  }, [fades])
  useEffect(() => {
    measure()
    const node = viewport.current
    if (node === null || !fades || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    if (node.firstElementChild !== null) observer.observe(node.firstElementChild)
    return () => observer.disconnect()
  }, [fades, measure])
  const mask = fades
    ? `linear-gradient(to bottom, transparent 0, black ${edges.top ? FADE : 0}px, black calc(100% - ${edges.bottom ? FADE : 0}px), transparent 100%)`
    : undefined
  const named = aria["aria-label"] !== undefined
  return (
    <RadixScrollArea.Root
      type="hover"
      scrollHideDelay={600}
      className={cx("relative overflow-hidden", className)}
      style={style}
    >
      <RadixScrollArea.Viewport
        ref={viewport}
        onScroll={measure}
        {...(named ? { tabIndex: 0, role: "region", "aria-label": aria["aria-label"] } : {})}
        className={cx(
          "size-full rounded-[inherit]",
          named && focusRing,
          named && "focus-visible:-outline-offset-2",
          viewportClassName,
        )}
        style={mask === undefined ? undefined : { maskImage: mask, WebkitMaskImage: mask }}
      >
        {children}
      </RadixScrollArea.Viewport>
      {orientation === "horizontal" ? null : <Bar orientation="vertical" />}
      {orientation === "vertical" ? null : <Bar orientation="horizontal" />}
      <RadixScrollArea.Corner />
    </RadixScrollArea.Root>
  )
}

const Bar = ({ orientation }: { readonly orientation: "vertical" | "horizontal" }) => (
  <RadixScrollArea.Scrollbar
    orientation={orientation}
    className={cx(
      "z-10 flex touch-none p-0.5 select-none",
      "data-[state=visible]:animate-fade-in data-[state=hidden]:animate-fade-out",
      orientation === "vertical" ? "h-full w-2" : "h-2 flex-col",
    )}
  >
    <RadixScrollArea.Thumb className="relative flex-1 rounded-full bg-strong transition-colors duration-fast hover:bg-control" />
  </RadixScrollArea.Scrollbar>
)
