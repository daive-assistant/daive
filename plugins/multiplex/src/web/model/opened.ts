import { geometryOf, placeOf } from "./cells.ts"

/**
 * The tiles open beyond those opened by their size: one by my hand (a click or a typed digit
 * replaces it), one by a glance (a hold until its release; Follow when nothing is held).
 */
export interface Opened {
  readonly hand: string | null
  readonly glance: string | null
}

/** Nothing open. */
export const NOTHING_OPEN: Opened = { hand: null, glance: null }

/**
 * The shown tracks the open tiles stretch, as indices among the tracks of `seats`' geometry: two
 * at most on each axis, one tile by the hand and one by a glance. Pure.
 */
export const openedTracks = (
  opened: Opened,
  seats: ReadonlyArray<string | null>,
): { readonly columns: ReadonlyArray<number>; readonly rows: ReadonlyArray<number> } => {
  const geometry = geometryOf(seats)
  const columns = new Set<number>()
  const rows = new Set<number>()
  for (const id of new Set([opened.hand, opened.glance])) {
    if (id === null) continue
    const seat = seats.indexOf(id)
    const place = seat === -1 ? null : placeOf(seat, geometry)
    if (place === null) continue
    columns.add(place.column)
    rows.add(place.row)
  }
  return { columns: [...columns], rows: [...rows] }
}

/** `id` opened by my hand (`null`: none); it is no longer a glance. Pure. */
export const byHand = (opened: Opened, id: string | null): Opened => ({
  hand: id,
  glance: id !== null && opened.glance === id ? null : opened.glance,
})

/** `id` opened by a glance (`null`: none), unless my hand already opened it. Pure. */
export const glancing = (opened: Opened, id: string | null): Opened => ({
  hand: opened.hand,
  glance: id !== null && opened.hand === id ? null : id,
})
