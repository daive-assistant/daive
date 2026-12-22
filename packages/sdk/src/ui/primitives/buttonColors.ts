import { cx } from "../internal/cx.ts"
import type { Tint } from "../types.ts"

/**
 * The colors an action's next-step button may take (`ButtonLook.color`), by name: the theme's
 * `button-*` fills, each with a label of 4.5:1 at least, in both themes. Violet, the primary
 * button's own, comes first: the default.
 */
export const BUTTON_COLORS = [
  { name: "violet", label: "colorViolet" },
  { name: "indigo", label: "colorIndigo" },
  { name: "blue", label: "colorBlue" },
  { name: "sky", label: "colorSky" },
  { name: "teal", label: "colorTeal" },
  { name: "emerald", label: "colorEmerald" },
  { name: "amber", label: "colorAmber" },
  { name: "orange", label: "colorOrange" },
  { name: "red", label: "colorRed" },
  { name: "pink", label: "colorPink" },
  { name: "fuchsia", label: "colorFuchsia" },
  { name: "graphite", label: "colorGraphite" },
] as const satisfies ReadonlyArray<{ readonly name: string; readonly label: `color${string}` }>

export type ButtonColor = (typeof BUTTON_COLORS)[number]
export type ButtonColorName = ButtonColor["name"]

/** The default color of a next-step button: the primary button's violet. */
export const DEFAULT_BUTTON_COLOR = "violet"

/** The entry of a color's name; `null` for a name the list does not hold. */
export const buttonColorEntry = (name: string | null | undefined): ButtonColor | null =>
  BUTTON_COLORS.find((one) => one.name === name) ?? null

/** The name to draw for a color: its own, else violet (a name another version of Daive wrote). */
export const buttonColorOf = (name: string | null | undefined): ButtonColorName =>
  buttonColorEntry(name)?.name ?? DEFAULT_BUTTON_COLOR

/** A color's fill and its text, still: a swatch, a preview. Written out whole for Tailwind. */
export const BUTTON_COLOR_FACE: Readonly<Record<ButtonColorName, string>> = {
  violet: "bg-button-violet text-button-violet-fg",
  indigo: "bg-button-indigo text-button-indigo-fg",
  blue: "bg-button-blue text-button-blue-fg",
  sky: "bg-button-sky text-button-sky-fg",
  teal: "bg-button-teal text-button-teal-fg",
  emerald: "bg-button-emerald text-button-emerald-fg",
  amber: "bg-button-amber text-button-amber-fg",
  orange: "bg-button-orange text-button-orange-fg",
  red: "bg-button-red text-button-red-fg",
  pink: "bg-button-pink text-button-pink-fg",
  fuchsia: "bg-button-fuchsia text-button-fuchsia-fg",
  graphite: "bg-button-graphite text-button-graphite-fg",
}

/** The tint of a color: the action that took it, as a tile or an icon, wherever it is listed. */
export const BUTTON_COLOR_TINT: Readonly<Record<ButtonColorName, Tint>> = {
  violet: "violet",
  indigo: "indigo",
  blue: "blue",
  sky: "sky",
  teal: "teal",
  emerald: "emerald",
  amber: "amber",
  orange: "orange",
  red: "red",
  pink: "pink",
  fuchsia: "fuchsia",
  graphite: "zinc",
}

/** Its hover and its press, while the button is usable (`Button`'s `primary` look). */
const MOTION: Readonly<Record<ButtonColorName, string>> = {
  violet:
    "not-data-disabled:hover:bg-button-violet-hover not-data-disabled:active:bg-button-violet-pressed",
  indigo:
    "not-data-disabled:hover:bg-button-indigo-hover not-data-disabled:active:bg-button-indigo-pressed",
  blue: "not-data-disabled:hover:bg-button-blue-hover not-data-disabled:active:bg-button-blue-pressed",
  sky: "not-data-disabled:hover:bg-button-sky-hover not-data-disabled:active:bg-button-sky-pressed",
  teal: "not-data-disabled:hover:bg-button-teal-hover not-data-disabled:active:bg-button-teal-pressed",
  emerald:
    "not-data-disabled:hover:bg-button-emerald-hover not-data-disabled:active:bg-button-emerald-pressed",
  amber:
    "not-data-disabled:hover:bg-button-amber-hover not-data-disabled:active:bg-button-amber-pressed",
  orange:
    "not-data-disabled:hover:bg-button-orange-hover not-data-disabled:active:bg-button-orange-pressed",
  red: "not-data-disabled:hover:bg-button-red-hover not-data-disabled:active:bg-button-red-pressed",
  pink: "not-data-disabled:hover:bg-button-pink-hover not-data-disabled:active:bg-button-pink-pressed",
  fuchsia:
    "not-data-disabled:hover:bg-button-fuchsia-hover not-data-disabled:active:bg-button-fuchsia-pressed",
  graphite:
    "not-data-disabled:hover:bg-button-graphite-hover not-data-disabled:active:bg-button-graphite-pressed",
}

/** The `primary` look of `Button` in a color: its fill, its text, its shadow, hover and press. */
export const buttonColorLook = (name: string | null | undefined): string => {
  const color = buttonColorOf(name)
  return cx(BUTTON_COLOR_FACE[color], "shadow-xs", MOTION[color], "data-disabled:opacity-50")
}
