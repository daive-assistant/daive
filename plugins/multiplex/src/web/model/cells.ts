/** The gutter between two tracks of the wall, in pixels. */
export const GAP = 12

/** Where a seat sits: its column and its row, from 0, before any track folds. */
export interface Cell {
  readonly column: number
  readonly row: number
}

/**
 * Where seat `seat` (from 0) sits: square shells, so that a seat never moves when others come
 * (`1 2 5 / 3 4 6 / 7 8 9`). Pure.
 */
export const cellOf = (seat: number): Cell => {
  const shell = Math.floor(Math.sqrt(seat))
  const rest = seat - shell * shell
  return rest < shell ? { column: shell, row: rest } : { column: rest - shell, row: shell }
}

/** The grid seats 0 to `count - 1` fill: 1×1, 2×1, 2×2, 3×2, 3×3… Pure. */
export const gridOf = (count: number): { readonly columns: number; readonly rows: number } => {
  const columns = Math.ceil(Math.sqrt(count))
  return { columns, rows: count === 0 ? 0 : Math.ceil(count / columns) }
}

/** The tracks the wall shows: a column or a row where no seat is taken folds away; numbers stay. */
export interface Geometry {
  readonly columns: ReadonlyArray<number>
  readonly rows: ReadonlyArray<number>
}

const sorted = (values: ReadonlyArray<number>): ReadonlyArray<number> =>
  [...new Set(values)].toSorted((a, b) => a - b)

/** The shown tracks of `seats` (`null`: an empty seat). Pure. */
export const geometryOf = (seats: ReadonlyArray<string | null>): Geometry => {
  const cells = seats.flatMap((id, seat) => (id === null ? [] : [cellOf(seat)]))
  return {
    columns: sorted(cells.map((cell) => cell.column)),
    rows: sorted(cells.map((cell) => cell.row)),
  }
}

/** Whether seat `seat` sits on shown tracks: taking it changes no size. Pure. */
export const fits = (seat: number, { columns, rows }: Geometry): boolean => {
  const cell = cellOf(seat)
  return columns.includes(cell.column) && rows.includes(cell.row)
}

/** Where seat `seat` shows among the tracks of `geometry` (from 0), `null` off them. Pure. */
export const placeOf = (
  seat: number,
  geometry: Geometry,
): { readonly column: number; readonly row: number } | null => {
  const cell = cellOf(seat)
  const column = geometry.columns.indexOf(cell.column)
  const row = geometry.rows.indexOf(cell.row)
  return column === -1 || row === -1 ? null : { column, row }
}
