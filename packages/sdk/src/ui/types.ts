import type { ComponentType } from "react"

/** A lucide icon, or any component with the same props. */
export type LucideIcon = ComponentType<{
  readonly className?: string
  readonly "aria-hidden"?: boolean | "true" | "false"
}>

/**
 * The status tones: zinc, violet, orange (what waits for me), amber (`warning`: cut
 * short, or to mind), emerald, red and sky. A status is never told by its tone alone.
 */
export type Tone = "neutral" | "working" | "waiting" | "warning" | "success" | "danger" | "info"

export type Size = "sm" | "md" | "lg"

/**
 * The soft chips that tell kinds, plugins and people apart (v0's), and the actions whose button
 * color the person picked (`BUTTON_COLOR_TINT`). `lime`, `aqua`, `lilac` and
 * `stone` are the names of the brand era, kept for their callers: emerald, sky, violet and zinc.
 */
export type Tint =
  | "violet"
  | "sky"
  | "emerald"
  | "amber"
  | "rose"
  | "fuchsia"
  | "indigo"
  | "blue"
  | "teal"
  | "orange"
  | "red"
  | "pink"
  | "zinc"
  | "lime"
  | "aqua"
  | "lilac"
  | "stone"
