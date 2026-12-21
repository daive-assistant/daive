/** One pane of a `SplitPane`, as the pure resize rules see it. */
export interface PaneRule {
  readonly id: string
  /** Its smallest size, px. */
  readonly min: number
  /** Its largest size, px; none by default. */
  readonly max?: number | undefined
  /** Its first size in px, or `fill`: it takes what the others leave. */
  readonly default: number | "fill"
}

/** The pane a handle resizes: the fixed one of the two it separates. */
export const controlledPane = (panes: ReadonlyArray<PaneRule>, handle: number): number | null => {
  const before = panes[handle]
  const after = panes[handle + 1]
  if (before === undefined || after === undefined) return null
  if (before.default !== "fill") return handle
  if (after.default !== "fill") return handle + 1
  return null
}

/** The sizes of the fixed panes: the stored ones when they still fit, else the defaults. */
export const initialSizes = (
  panes: ReadonlyArray<PaneRule>,
  stored: Readonly<Record<string, number>> | null,
): Readonly<Record<string, number>> => {
  const sizes: Record<string, number> = {}
  for (const pane of panes) {
    if (pane.default === "fill") continue
    const kept = stored?.[pane.id]
    sizes[pane.id] =
      typeof kept === "number" && Number.isFinite(kept)
        ? clamp(kept, pane.min, pane.max)
        : pane.default
  }
  return sizes
}

/**
 * The sizes of the fixed panes now, and those kept of panes not shown: a pane that comes into the
 * split (a pane whose id changed: one width per thing it shows) takes the size kept for its id, else
 * its default. The other kept sizes stay, for when their pane comes back.
 */
export const sizesOf = (
  panes: ReadonlyArray<PaneRule>,
  sizes: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> => ({ ...sizes, ...initialSizes(panes, sizes) })

const clamp = (value: number, min: number, max: number | undefined) =>
  Math.max(min, Math.min(max ?? Number.POSITIVE_INFINITY, value))

/**
 * Moves the handle `handle` by `delta` px (towards the end: right or down). The pane it controls
 * grows or shrinks within its own bounds, and never squeezes the filling pane under its minimum.
 */
export const resizePane = (input: {
  readonly panes: ReadonlyArray<PaneRule>
  readonly sizes: Readonly<Record<string, number>>
  readonly handle: number
  readonly delta: number
  /** The container's size along the split, px; `null` before it is measured. */
  readonly container: number | null
}): Readonly<Record<string, number>> => {
  const { panes, sizes, handle, delta, container } = input
  const index = controlledPane(panes, handle)
  if (index === null) return sizes
  const pane = panes[index]
  if (pane === undefined) return sizes
  const current = sizes[pane.id] ?? (pane.default === "fill" ? 0 : pane.default)
  // The pane before the handle grows when the handle moves on; the one after it shrinks.
  const wanted = index === handle ? current + delta : current - delta
  let ceiling = pane.max ?? Number.POSITIVE_INFINITY
  if (container !== null) {
    const others = panes.reduce(
      (sum, other) =>
        other.id === pane.id
          ? sum
          : sum + (other.default === "fill" ? other.min : (sizes[other.id] ?? other.min)),
      0,
    )
    ceiling = Math.min(ceiling, container - others)
  }
  const next = Math.round(Math.max(pane.min, Math.min(ceiling, wanted)))
  return next === current ? sizes : { ...sizes, [pane.id]: next }
}

/**
 * The fixed pane that covers the filling one: below `cover` px of the split, the last fixed pane
 * open (not `held`) lies over it, the filling pane staying mounted underneath. `null` when the
 * split is wide enough, has no `cover`, is not measured yet, or has no such pane open.
 */
export const coveringPane = (
  panes: ReadonlyArray<PaneRule>,
  held: Readonly<Record<string, number>>,
  cover: number | undefined,
  container: number | null,
): string | null => {
  if (cover === undefined || container === null || container >= cover) return null
  const open = panes.filter((pane) => pane.default !== "fill" && held[pane.id] === undefined)
  return open.at(-1)?.id ?? null
}

/**
 * The sizes to draw: `sizes`, with each fixed pane held to what is left once the filling pane has
 * its minimum and the other fixed panes theirs, so that a width kept from a wider window (or a
 * panel that opens in a narrow one) never pushes the filling pane out of sight. A pane held at
 * a size of its own (`held`: a collapsed rail) keeps it. Nothing changes before the container is
 * measured. The stored sizes are left as they are: the window may grow back.
 */
export const fittedSizes = (
  panes: ReadonlyArray<PaneRule>,
  sizes: Readonly<Record<string, number>>,
  held: Readonly<Record<string, number>>,
  container: number | null,
): Readonly<Record<string, number>> => {
  const fitted: Record<string, number> = {}
  if (container === null) {
    for (const pane of panes) {
      const size = held[pane.id] ?? sizes[pane.id]
      if (size !== undefined) fitted[pane.id] = size
    }
    return fitted
  }
  // Bound to be taken: a held pane's size, and the filling pane's minimum.
  let taken = 0
  for (const pane of panes) {
    const kept = held[pane.id]
    if (kept !== undefined) {
      fitted[pane.id] = kept
      taken += kept
    } else if (pane.default === "fill") taken += pane.min
  }
  const free = panes.filter((pane) => pane.default !== "fill" && held[pane.id] === undefined)
  let later = free.reduce((sum, pane) => sum + pane.min, 0)
  for (const pane of free) {
    later -= pane.min
    const wanted = sizes[pane.id] ?? pane.min
    const ceiling = Math.max(pane.min, container - taken - later)
    const size = Math.min(wanted, ceiling)
    fitted[pane.id] = size
    taken += size
  }
  return fitted
}
