import type { KeyboardEvent } from "react"
import type { TileActions } from "./TileFrame.tsx"

/** Where a tile shows on the wall, from 1: a cell of the grid, or a row of the list (column 1). */
export interface Placed {
  readonly id: string
  readonly seat: number
  readonly column: number
  readonly row: number
}

type Direction = "left" | "right" | "up" | "down"

const DIRECTIONS: Readonly<Record<string, Direction>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

/** The tile an arrow leads to from `from`, on the wall as it shows: the nearest that way. Pure. */
export const neighbourOf = (
  placed: ReadonlyArray<Placed>,
  from: Placed,
  direction: Direction,
): Placed | null => {
  const isAhead: Readonly<Record<Direction, (one: Placed) => boolean>> = {
    left: (one) => one.column < from.column,
    right: (one) => one.column > from.column,
    up: (one) => one.row < from.row,
    down: (one) => one.row > from.row,
  }
  const ahead = placed.filter(isAhead[direction])
  const along = (one: Placed) =>
    direction === "left" || direction === "right"
      ? [Math.abs(one.column - from.column), Math.abs(one.row - from.row)]
      : [Math.abs(one.row - from.row), Math.abs(one.column - from.column)]
  return (
    ahead.toSorted((a, b) => {
      const [a1 = 0, a2 = 0] = along(a)
      const [b1 = 0, b2 = 0] = along(b)
      return a2 - b2 || a1 - b1 || a.seat - b.seat
    })[0] ?? null
  )
}

/**
 * The keys of the wall on a tile that has the focus, the grid's and the list's alike: the arrows
 * move the focus as the wall shows, `Enter` opens the tile to write, `Space` presses it as a digit
 * does. Keys of a conversation open in a tile win while the focus is inside it.
 */
export const onWallKeyDown =
  (wall: {
    readonly placed: ReadonlyArray<Placed>
    readonly actions: TileActions
    /** An arrow moved the focus to `id`. */
    readonly onFocusTile: (id: string) => void
    /** Space went down on the tile `id`: a press, held or typed. */
    readonly onSpace: (id: string) => void
  }) =>
  (event: KeyboardEvent<HTMLElement>): void => {
    const target = event.target as HTMLElement
    const id = target.getAttribute("data-tile")
    if (id === null) return
    const from = wall.placed.find((one) => one.id === id)
    if (from === undefined) return
    const direction = DIRECTIONS[event.key]
    if (direction !== undefined && !event.altKey && !event.metaKey && !event.ctrlKey) {
      const next = neighbourOf(wall.placed, from, direction)
      event.preventDefault()
      if (next !== null) wall.onFocusTile(next.id)
      return
    }
    if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault()
      wall.actions.open(id, "composer")
      return
    }
    const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey
    if (event.code === "Space" && plain) {
      event.preventDefault()
      if (!event.repeat) wall.onSpace(id)
    }
  }
