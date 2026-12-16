import { useEffect, useLayoutEffect, useState } from "react"

/** A box's size in whole pixels. */
export interface BoxSize {
  readonly width: number
  readonly height: number
}

/** Layout effects warn on a server: a plain effect there, which never runs anyway. */
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

/**
 * The size of an element, followed as it changes (a `ResizeObserver`); `null` before it is
 * measured, and where there is no layout (a server, a test DOM that measures everything 0 × 0).
 * It takes the node rather than a ref, so that it follows an element mounted later (a chart that
 * had no data, then has some): keep the node in state with a callback ref.
 */
export const useBoxSize = (node: HTMLElement | null): BoxSize | null => {
  const [size, setSize] = useState<BoxSize | null>(null)
  useBrowserLayoutEffect(() => {
    if (node === null) return
    const read = (width: number, height: number) => {
      const next = { width: Math.round(width), height: Math.round(height) }
      if (next.width <= 0 || next.height <= 0) return
      setSize((current) =>
        current !== null && current.width === next.width && current.height === next.height
          ? current
          : next,
      )
    }
    const rect = node.getBoundingClientRect()
    read(rect.width, rect.height)
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) read(entry.contentRect.width, entry.contentRect.height)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return size
}

/** The size drawn before a box is measured, or where it never is (tests, a server). */
export const FALLBACK_SIZE: BoxSize = { width: 480, height: 240 }
