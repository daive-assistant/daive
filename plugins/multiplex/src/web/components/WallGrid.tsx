import { type KeyboardEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { geometryOf, placeOf } from "../model/cells.ts"
import { type Opened, openedTracks } from "../model/opened.ts"
import { bySizeNow, GLIMPSE_FROM, restOf, type Size } from "../model/shape.ts"
import { LEAST, OPEN, tracksOf } from "../model/tracks.ts"
import { type TileActions, TileFrame } from "./TileFrame.tsx"
import type { TileFocus } from "./TileOpen.tsx"
import type { QuietControl } from "./useQuiet.tsx"

/** The box until it is measured: the wall of the spec's screens. */
const UNMEASURED: Size = { width: 1330, height: 790 }

/** Where a tile shows on the grid, from 1. */
interface Placed {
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

/** The tile an arrow leads to from `from`, on the grid as it shows: the nearest that way. Pure. */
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

const px = (tracks: ReadonlyArray<number>) =>
  tracks.map((size) => `${Math.max(0, Math.floor(size))}px`).join(" ")

/**
 * The wall as a grid: only the tracks where a seat is taken, an open tile's column and row
 * stretched and the others squeezed, at once (no animation, which would stretch the text). Its
 * tiles are drawn in the order of their ids and placed by `grid-column` / `grid-row`: a tile that
 * moves is never mounted again. One tab stop; the arrows follow the grid as it shows.
 *
 * Three tiles or fewer, each at least 400 × 360 at rest, are conversations by their size
 * (`opensAlone`), judged at rest only: one that shrinks because I open another stays mounted. A
 * tile reads what its session did only from 88 px high.
 */
export const WallGrid = ({
  seats,
  opened,
  held,
  focusIn,
  focused,
  frozen,
  actions,
  quiet,
  onFocusTile,
  onSpace,
}: {
  readonly seats: ReadonlyArray<string | null>
  readonly opened: Opened
  /** The tile a digit or Space is held on. */
  readonly held: string | null
  /** The open tile whose field, or card of what it asks me, takes the focus. */
  readonly focusIn: { readonly id: string; readonly focus: TileFocus } | null
  readonly focused: string | null
  readonly frozen: boolean
  readonly actions: TileActions
  readonly quiet: QuietControl
  /** An arrow moved the focus to `id`. */
  readonly onFocusTile: (id: string) => void
  /** Space went down on the tile `id` that has the focus: a press, held or typed. */
  readonly onSpace: (id: string) => void
}) => {
  const box = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<Size>(UNMEASURED)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const { width, height } = element.getBoundingClientRect()
      if (width > 0 && height > 0) setSize({ width, height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const geometry = useMemo(() => geometryOf(seats), [seats])
  const stretched = useMemo(() => openedTracks(opened, seats), [opened, seats])
  const columns = tracksOf({
    count: geometry.columns.length,
    room: size.width,
    opened: stretched.columns,
    want: OPEN.width,
    least: LEAST.width,
  })
  const rows = tracksOf({
    count: geometry.rows.length,
    room: size.height,
    opened: stretched.rows,
    want: OPEN.height,
    least: LEAST.height,
  })
  const placed = useMemo(
    () =>
      seats.flatMap((id, seat): ReadonlyArray<Placed> => {
        const place = id === null ? null : placeOf(seat, geometry)
        return id === null || place === null
          ? []
          : [{ id, seat, column: place.column + 1, row: place.row + 1 }]
      }),
    [seats, geometry],
  )
  // Judged at rest, else as it was: a conversation mounted by its size stays while another opens.
  const bySize = useRef(false)
  bySize.current = bySizeNow(bySize.current, {
    tiles: placed.length,
    rest: restOf(geometry, size),
    atRest: opened.hand === null && opened.glance === null,
  })
  const ordered = useMemo(() => placed.toSorted((a, b) => (a.id < b.id ? -1 : 1)), [placed])
  const tabStop =
    focused !== null && placed.some((one) => one.id === focused) ? focused : (placed[0]?.id ?? null)
  const open = new Set([opened.hand, opened.glance])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const id = target.getAttribute("data-tile")
    // Keys of a conversation open in a tile win while the focus is inside it.
    if (id === null) return
    const from = placed.find((one) => one.id === id)
    if (from === undefined) return
    const direction = DIRECTIONS[event.key]
    if (direction !== undefined && !event.altKey && !event.metaKey && !event.ctrlKey) {
      const next = neighbourOf(placed, from, direction)
      event.preventDefault()
      if (next !== null) onFocusTile(next.id)
      return
    }
    if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault()
      actions.open(id, "composer")
      return
    }
    const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey
    if (event.code === "Space" && plain) {
      event.preventDefault()
      if (!event.repeat) onSpace(id)
    }
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a CSS grid whose tiles are placed by their seat, which a table cannot do.
    <div
      ref={box}
      role="grid"
      aria-colcount={geometry.columns.length}
      aria-rowcount={geometry.rows.length}
      onKeyDown={onKeyDown}
      className="grid min-h-0 flex-1 gap-3"
      style={{ gridTemplateColumns: px(columns), gridTemplateRows: px(rows) }}
    >
      {ordered.map((one) => (
        <TileFrame
          key={one.id}
          id={one.id}
          seat={one.seat}
          column={one.column}
          row={one.row}
          open={open.has(one.id)}
          bySize={bySize.current}
          marksRead={one.id === opened.hand}
          glimpse={(rows[one.row - 1] ?? 0) >= GLIMPSE_FROM}
          held={one.id === held}
          focus={focusIn !== null && one.id === focusIn.id ? focusIn.focus : null}
          focused={one.id === tabStop}
          frozen={frozen}
          seats={Math.max(9, seats.length)}
          actions={actions}
          quiet={quiet}
        />
      ))}
    </div>
  )
}
