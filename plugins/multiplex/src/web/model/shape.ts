import { GAP, type Geometry } from "./cells.ts"

/** A box, in pixels. */
export interface Size {
  readonly width: number
  readonly height: number
}

/** The least a tile at rest must have to be read in a grid. */
export const REST = { width: 176, height: 88 } as const

/**
 * A wall of tiles, or one column of rows when a tile at rest would be too small to read. `tiles`:
 * the seats taken. Pure.
 */
export const shapeOf = (tiles: number, geometry: Geometry, box: Size): "grid" | "list" => {
  if (box.width < 480 || tiles > 49) return "list"
  const columns = Math.max(1, geometry.columns.length)
  const rows = Math.max(1, geometry.rows.length)
  return (box.width - GAP * (columns - 1)) / columns >= REST.width &&
    (box.height - GAP * (rows - 1)) / rows >= REST.height
    ? "grid"
    : "list"
}

/** How many tiles may each be a conversation by their size alone: 4, then 6, once the bench holds six drafts. */
export const OPENS_ALONE = 3

/** Whether every tile is a conversation by its size alone. Judged at rest, never while one is open. Pure. */
export const opensAlone = (tiles: number, rest: Size): boolean =>
  tiles <= OPENS_ALONE && rest.width >= 400 && rest.height >= 360

/** From this height a tile shows what its session did last (`Host.SessionGlimpse`); under it, nothing is read. */
export const GLIMPSE_FROM = 88

/** The size of each tile when none is open: the box shared by the shown tracks. Pure. */
export const restOf = (geometry: Geometry, box: Size): Size => {
  const columns = Math.max(1, geometry.columns.length)
  const rows = Math.max(1, geometry.rows.length)
  return {
    width: (box.width - GAP * (columns - 1)) / columns,
    height: (box.height - GAP * (rows - 1)) / rows,
  }
}

/**
 * Whether the tiles are conversations by their size: judged at rest (`atRest`, nothing open by my
 * hand nor a glance), else as it `was`, so that a conversation that shrinks because I open another
 * stays mounted. Pure.
 */
export const bySizeNow = (
  was: boolean,
  input: { readonly tiles: number; readonly rest: Size; readonly atRest: boolean },
): boolean => (input.atRest ? opensAlone(input.tiles, input.rest) : was)
