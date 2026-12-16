/** Class names joined, the falsy ones left out. `className` from props goes last. */
export const cx = (...classes: ReadonlyArray<string | false | null | undefined>): string =>
  classes.filter((name) => typeof name === "string" && name !== "").join(" ")

/**
 * The focus ring of every interactive element, on keyboard focus only.
 * `outline-hidden`, not `outline-none`: Tailwind 4's `outline-none` sets the outline style
 * variable to `none`, which a later `outline-2` would inherit.
 */
export const focusRing =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-focus"

/** The same ring, drawn inside: for rows and items whose container clips. */
export const focusRingInset =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus"
