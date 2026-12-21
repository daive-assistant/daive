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
