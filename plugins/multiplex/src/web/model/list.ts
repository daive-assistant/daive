/** A row of the list at rest: its seat, its state, its title and its time. */
export const ROW = 56

/** A row that carries a simple request: its compact card, `Allow` and `Deny`, fits. */
export const ROW_ASKS = 88

/** The most an open row unfolds to, in place. */
export const ROW_OPEN = 560

/** The gutter between two rows. */
export const ROW_GAP = 4

/** How far beyond the box rows stay mounted, above and below. */
export const MARGIN = 200

/** What decides the height of a row. */
export interface RowShape {
  readonly id: string
  /** Its seat, from 0. */
  readonly seat: number
  /** Open by my hand or a glance: it unfolds in place. */
  readonly open: boolean
  /** It asks me something a compact card shows whole. */
  readonly simple: boolean
}

/** A row where the list draws it: its top and its height, fixed. */
export interface Laid {
  readonly id: string
  readonly seat: number
  readonly top: number
  readonly height: number
}

/** The height of a row in a box `room` pixels high: an open one unfolds to fill it, 560 at most. Pure. */
export const rowHeightOf = (row: Pick<RowShape, "open" | "simple">, room: number): number =>
  row.open ? Math.max(ROW, Math.min(ROW_OPEN, Math.floor(room))) : row.simple ? ROW_ASKS : ROW

/**
 * The seats taken, as rows from seat 1 down: each at a fixed top, so that drawing one changes no
 * other's place. `total`: the height of the whole list. Pure.
 */
export const layOut = (
  rows: ReadonlyArray<RowShape>,
  room: number,
): { readonly rows: ReadonlyArray<Laid>; readonly total: number } => {
  let top = 0
  const laid = rows
    .toSorted((a, b) => a.seat - b.seat)
    .map((row): Laid => {
      const height = rowHeightOf(row, room)
      const one = { id: row.id, seat: row.seat, top, height }
      top += height + ROW_GAP
      return one
    })
  return { rows: laid, total: Math.max(0, top - ROW_GAP) }
}

/** The rows of `seats` (`null`: an empty seat) in the order of their seats. Pure. */
export const rowsOf = (
  seats: ReadonlyArray<string | null>,
  open: ReadonlySet<string>,
  simple: ReadonlySet<string>,
): ReadonlyArray<RowShape> =>
  seats.flatMap((id, seat) =>
    id === null ? [] : [{ id, seat, open: open.has(id), simple: simple.has(id) }],
  )

/**
 * The rows mounted: those that cross the box seen from `scrollTop`, `margin` pixels more above and
 * below, and the `kept` ones (the focused one, those open), wherever they are. Pure.
 */
export const mountedOf = (
  laid: ReadonlyArray<Laid>,
  view: { readonly scrollTop: number; readonly height: number },
  kept: ReadonlySet<string>,
  margin: number = MARGIN,
): ReadonlyArray<Laid> => {
  const from = view.scrollTop - margin
  const to = view.scrollTop + view.height + margin
  return laid.filter((row) => kept.has(row.id) || (row.top < to && row.top + row.height > from))
}

/**
 * The scroll that shows `row` with the least move from `scrollTop`: unchanged when it is already
 * seen whole, else its top or its bottom at the edge (its top when it is taller than the box). Pure.
 */
export const scrollToShow = (row: Laid, scrollTop: number, height: number): number => {
  if (row.top < scrollTop || row.height >= height) return row.top
  if (row.top + row.height > scrollTop + height) return row.top + row.height - height
  return scrollTop
}
