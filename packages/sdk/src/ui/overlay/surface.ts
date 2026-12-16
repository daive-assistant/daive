import { cx } from "../internal/cx.ts"

/**
 * The floating surface of popovers, menus and select lists, v0's: white (zinc-900 in dark), a 1 px
 * line (zinc-700 in dark), radius 12, its `shadow-xl`; it scales from 0.97 and fades in from its
 * anchor side, and leaves faster.
 */
export const POPOVER_SURFACE = cx(
  "z-[56] overflow-hidden rounded-xl border border-field-line bg-overlay text-primary shadow-md",
  "data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
)

/** One row of a menu or a list in a popover: 32 px, radius 8, highlighted on hover and arrows. */
export const MENU_ITEM = cx(
  "relative flex min-h-8 cursor-default items-center gap-2 rounded-lg px-2.5 py-1.5 text-body outline-hidden select-none",
  "data-highlighted:bg-hover data-[state=open]:bg-hover",
)
