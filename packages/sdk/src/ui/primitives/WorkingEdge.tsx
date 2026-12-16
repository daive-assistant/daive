import type { CSSProperties } from "react"
import { useReducedMotion } from "../internal/useReducedMotion.ts"

/** Only the border's width of the box shows: the light runs along the edge, not over the content. */
const RING: CSSProperties = {
  padding: "1.5px",
  mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
}

/** The light: the brand's violet then indigo, a quarter of the way round, the rest clear. */
const LIGHT =
  "conic-gradient(from var(--daive-edge-angle), transparent 0 55%, color-mix(in oklab, var(--color-brand-from) 50%, transparent) 72%, var(--color-brand-from) 88%, var(--color-brand-to) 96%, transparent 100%)"

/** Under reduced motion: a still ring of the brand's violet. */
const STILL = "color-mix(in oklab, var(--color-brand-from) 60%, transparent)"

/**
 * What works now, told by its edge (v0's Multiplex tiles): a light that runs round the border of
 * its parent, which must be positioned and rounded; a still ring when the person asked for less
 * motion. It draws over the border alone and never takes a click. Never the only sign: say the
 * state in words or by an icon beside it.
 */
export const WorkingEdge = ({ className }: { readonly className?: string | undefined }) => {
  const reduced = useReducedMotion()
  return (
    <span
      aria-hidden
      data-working-edge=""
      style={{ ...RING, background: reduced ? STILL : LIGHT }}
      className={`pointer-events-none absolute inset-0 z-[1] rounded-[inherit] ${reduced ? "" : "animate-edge-turn"} ${className ?? ""}`}
    />
  )
}
