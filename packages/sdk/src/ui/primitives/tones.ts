import type { Tint, Tone } from "../types.ts"

/**
 * Class names per tone, written out whole so that Tailwind finds them in the sources. One table
 * per use, never a class name built from a variable.
 */

/** A soft fill with its text: badges, banners, toasts. */
export const TONE_SOFT: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral-soft text-neutral",
  working: "bg-working-soft text-working",
  waiting: "bg-waiting-soft text-waiting",
  warning: "bg-warning-soft text-warning",
  success: "bg-success-soft text-success",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
}

/** v0's pill: the soft fill, its text and an inset ring of its line. */
export const TONE_PILL: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral-soft text-neutral ring-neutral-line",
  working: "bg-working-soft text-working ring-working-line",
  waiting: "bg-waiting-soft text-waiting ring-waiting-line",
  warning: "bg-warning-soft text-warning ring-warning-line",
  success: "bg-success-soft text-success ring-success-line",
  danger: "bg-danger-soft text-danger ring-danger-line",
  info: "bg-info-soft text-info ring-info-line",
}

/** The soft fill alone: a card's header in a tone. */
export const TONE_SOFT_BG: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral-soft",
  working: "bg-working-soft",
  waiting: "bg-waiting-soft",
  warning: "bg-warning-soft",
  success: "bg-success-soft",
  danger: "bg-danger-soft",
  info: "bg-info-soft",
}

/** The text alone, in its tone: a tone card's summary. */
export const TONE_TEXT: Readonly<Record<Tone, string>> = {
  neutral: "text-neutral",
  working: "text-working",
  waiting: "text-waiting",
  warning: "text-warning",
  success: "text-success",
  danger: "text-danger",
  info: "text-info",
}

/** The strong fill (the text color as background, the soft one as text). */
export const TONE_SOLID: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral text-neutral-soft",
  working: "bg-working text-working-soft",
  waiting: "bg-waiting text-waiting-soft",
  warning: "bg-warning text-warning-soft",
  success: "bg-success text-success-soft",
  danger: "bg-danger text-danger-soft",
  info: "bg-info text-info-soft",
}

/** A line and its text, no fill. */
export const TONE_OUTLINE: Readonly<Record<Tone, string>> = {
  neutral: "border border-neutral-line text-neutral",
  working: "border border-working-line text-working",
  waiting: "border border-waiting-line text-waiting",
  warning: "border border-warning-line text-warning",
  success: "border border-success-line text-success",
  danger: "border border-danger-line text-danger",
  info: "border border-info-line text-info",
}

/** The line alone. */
export const TONE_LINE: Readonly<Record<Tone, string>> = {
  neutral: "border-neutral-line",
  working: "border-working-line",
  waiting: "border-waiting-line",
  warning: "border-warning-line",
  success: "border-success-line",
  danger: "border-danger-line",
  info: "border-info-line",
}

/** An icon or a dot on a surface. */
export const TONE_DOT_TEXT: Readonly<Record<Tone, string>> = {
  neutral: "text-neutral-dot",
  working: "text-working-dot",
  waiting: "text-waiting-dot",
  warning: "text-warning-dot",
  success: "text-success-dot",
  danger: "text-danger-dot",
  info: "text-info-dot",
}

export const TONE_DOT_BG: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral-dot",
  working: "bg-working-dot",
  waiting: "bg-waiting-dot",
  warning: "bg-warning-dot",
  success: "bg-success-dot",
  danger: "bg-danger-dot",
  info: "bg-info-dot",
}

/** A 2 or 3 px line at the start of a row or a card. */
export const TONE_EDGE: Readonly<Record<Tone, string>> = {
  neutral: "before:bg-neutral-dot",
  working: "before:bg-working-dot",
  waiting: "before:bg-waiting-dot",
  warning: "before:bg-warning-dot",
  success: "before:bg-success-dot",
  danger: "before:bg-danger-dot",
  info: "before:bg-info-dot",
}

/** The same line, on a list item, in the tone of the row it holds (`data-row-tone`). */
export const TONE_EDGE_OF_ROW = [
  "has-[[data-row-tone=neutral]]:before:bg-neutral-dot",
  "has-[[data-row-tone=working]]:before:bg-working-dot",
  "has-[[data-row-tone=waiting]]:before:bg-waiting-dot",
  "has-[[data-row-tone=warning]]:before:bg-warning-dot",
  "has-[[data-row-tone=success]]:before:bg-success-dot",
  "has-[[data-row-tone=danger]]:before:bg-danger-dot",
  "has-[[data-row-tone=info]]:before:bg-info-dot",
].join(" ")

/** A tint's soft background and its text or icon. */
export const TINT: Readonly<Record<Tint, string>> = {
  violet: "bg-tint-violet text-tint-violet-fg",
  sky: "bg-tint-sky text-tint-sky-fg",
  emerald: "bg-tint-emerald text-tint-emerald-fg",
  amber: "bg-tint-amber text-tint-amber-fg",
  rose: "bg-tint-rose text-tint-rose-fg",
  fuchsia: "bg-tint-fuchsia text-tint-fuchsia-fg",
  indigo: "bg-tint-indigo text-tint-indigo-fg",
  blue: "bg-tint-blue text-tint-blue-fg",
  teal: "bg-tint-teal text-tint-teal-fg",
  orange: "bg-tint-orange text-tint-orange-fg",
  red: "bg-tint-red text-tint-red-fg",
  pink: "bg-tint-pink text-tint-pink-fg",
  zinc: "bg-tint-zinc text-tint-zinc-fg",
  lime: "bg-tint-lime text-tint-lime-fg",
  aqua: "bg-tint-aqua text-tint-aqua-fg",
  lilac: "bg-tint-lilac text-tint-lilac-fg",
  stone: "bg-tint-stone text-tint-stone-fg",
}

/** A tint's text alone: an icon of a kind in a menu or a meta line. */
export const TINT_TEXT: Readonly<Record<Tint, string>> = {
  violet: "text-tint-violet-fg",
  sky: "text-tint-sky-fg",
  emerald: "text-tint-emerald-fg",
  amber: "text-tint-amber-fg",
  rose: "text-tint-rose-fg",
  fuchsia: "text-tint-fuchsia-fg",
  indigo: "text-tint-indigo-fg",
  blue: "text-tint-blue-fg",
  teal: "text-tint-teal-fg",
  orange: "text-tint-orange-fg",
  red: "text-tint-red-fg",
  pink: "text-tint-pink-fg",
  zinc: "text-tint-zinc-fg",
  lime: "text-tint-lime-fg",
  aqua: "text-tint-aqua-fg",
  lilac: "text-tint-lilac-fg",
  stone: "text-tint-stone-fg",
}

/** A tint's ring, inset: kind icons and stat cards, as v0's boxed icons. */
export const TINT_RING: Readonly<Record<Tint, string>> = {
  violet: "ring-tint-violet-line",
  sky: "ring-tint-sky-line",
  emerald: "ring-tint-emerald-line",
  amber: "ring-tint-amber-line",
  rose: "ring-tint-rose-line",
  fuchsia: "ring-tint-fuchsia-line",
  indigo: "ring-tint-indigo-line",
  blue: "ring-tint-blue-line",
  teal: "ring-tint-teal-line",
  orange: "ring-tint-orange-line",
  red: "ring-tint-red-line",
  pink: "ring-tint-pink-line",
  zinc: "ring-tint-zinc-line",
  lime: "ring-tint-lime-line",
  aqua: "ring-tint-aqua-line",
  lilac: "ring-tint-lilac-line",
  stone: "ring-tint-stone-line",
}

/** A tint one step stronger, its line as the fill: v0's avatars (100 on 700). */
export const TINT_STRONG: Readonly<Record<Tint, string>> = {
  violet: "bg-tint-violet-line text-tint-violet-fg",
  sky: "bg-tint-sky-line text-tint-sky-fg",
  emerald: "bg-tint-emerald-line text-tint-emerald-fg",
  amber: "bg-tint-amber-line text-tint-amber-fg",
  rose: "bg-tint-rose-line text-tint-rose-fg",
  fuchsia: "bg-tint-fuchsia-line text-tint-fuchsia-fg",
  indigo: "bg-tint-indigo-line text-tint-indigo-fg",
  blue: "bg-tint-blue-line text-tint-blue-fg",
  teal: "bg-tint-teal-line text-tint-teal-fg",
  orange: "bg-tint-orange-line text-tint-orange-fg",
  red: "bg-tint-red-line text-tint-red-fg",
  pink: "bg-tint-pink-line text-tint-pink-fg",
  zinc: "bg-tint-zinc-line text-tint-zinc-fg",
  lime: "bg-tint-lime-line text-tint-lime-fg",
  aqua: "bg-tint-aqua-line text-tint-aqua-fg",
  lilac: "bg-tint-lilac-line text-tint-lilac-fg",
  stone: "bg-tint-stone-line text-tint-stone-fg",
}

/** The tints a name is given one of, always the same (avatars, plugins): v0's six. */
export const NAME_TINTS: ReadonlyArray<Tint> = [
  "rose",
  "amber",
  "emerald",
  "sky",
  "violet",
  "fuchsia",
]

/** The tint of `name`, the same every time. */
export const tintOf = (name: string): Tint => {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return NAME_TINTS[Math.abs(hash) % NAME_TINTS.length] ?? "violet"
}
