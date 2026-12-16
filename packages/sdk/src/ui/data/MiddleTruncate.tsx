import { type ClipboardEvent, useLayoutEffect, useRef, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useWidth } from "../internal/useWidth.ts"
import { middleCut, tailOf } from "./middleCut.ts"

export { middleCut, tailOf } from "./middleCut.ts"

export interface MiddleTruncateProps {
  readonly text: string
  /** Characters kept at the end; default: the last `segments` of the path. */
  readonly keepEnd?: number | undefined
  /**
   * How many path segments the end keeps whole: 2 keeps the folder that tells a file apart
   * (`daive-sandbox-F2fGzT/settings.json`). Default 1.
   */
  readonly segments?: number | undefined
  readonly className?: string | undefined
}

let canvas: HTMLCanvasElement | null = null

/** How wide `text` is in the font of `node`; `null` where nothing can measure (tests). */
const measurer = (node: HTMLElement): ((text: string) => number) | null => {
  if (typeof document === "undefined") return null
  canvas ??= document.createElement("canvas")
  const context = canvas.getContext?.("2d")
  if (context === null || context === undefined) return null
  const style = getComputedStyle(node)
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const spacing = Number.parseFloat(style.letterSpacing) || 0
  return (one) => context.measureText(one).width + spacing * one.length
}

/**
 * A path cut in its middle when it does not fit: `~/code/…/worktrees/abc-12`, in one run of text
 * (no gap between the cut and the end). The end stays whole, the full text is in `title` and for
 * screen readers, and copying copies all of it. It takes the width of the whole text at most.
 */
export const MiddleTruncate = ({ text, keepEnd, segments, className }: MiddleTruncateProps) => {
  const box = useRef<HTMLSpanElement | null>(null)
  const width = useWidth(box)
  const [shown, setShown] = useState(text)
  useLayoutEffect(() => {
    const node = box.current
    if (node === null || width === null) return
    const measure = measurer(node)
    if (measure === null) return setShown(text)
    // Half a pixel of room: what the browser rounds.
    setShown(middleCut(text, tailOf(text, keepEnd, segments), (one) => measure(one) <= width + 0.5))
  }, [text, keepEnd, segments, width])
  const copyAll = (event: ClipboardEvent) => {
    event.clipboardData.setData("text/plain", text)
    event.preventDefault()
  }
  return (
    <span
      ref={box}
      title={text}
      onCopy={copyAll}
      className={cx(
        "inline-grid min-w-0 max-w-full grid-cols-[minmax(0,max-content)] overflow-hidden whitespace-pre align-bottom",
        className,
      )}
    >
      {/* The whole text gives the box its width; what fits is drawn in the same cell. */}
      <span aria-hidden className="invisible [grid-area:1/1]">
        {text}
      </span>
      <span aria-hidden className="overflow-hidden [grid-area:1/1]">
        {shown}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  )
}
