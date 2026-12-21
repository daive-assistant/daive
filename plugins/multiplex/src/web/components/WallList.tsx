import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import { layOut, mountedOf, rowsOf, scrollToShow } from "../model/list.ts"
import type { Opened } from "../model/opened.ts"
import type { Size } from "../model/shape.ts"
import { type TileActions, TileFrame } from "./TileFrame.tsx"
import type { TileFocus } from "./TileOpen.tsx"
import type { QuietControl } from "./useQuiet.tsx"
import { onWallKeyDown, type Placed } from "./wallKeys.ts"

/** The box until it is measured: the height of the spec's screens. */
const UNMEASURED: Size = { width: 400, height: 790 }

const NO_SIMPLE: ReadonlySet<string> = new Set()

/**
 * The wall as one column of rows, when a tile at rest would be too small to read in a grid (a box
 * under 480 px wide, more than 49 tiles): the same seats in their order, from 1, the same keys.
 * A row is 56 px high, 88 px when it carries a simple request; opening one unfolds it in place,
 * 560 px at most. The heights are fixed, so only the rows that cross the box and 200 px more on
 * each side are mounted, with the focused one and those open; each is drawn only while near the
 * box (`content-visibility: auto`). Rows are drawn in the order of their ids and placed by their
 * top: one that moves is never mounted again.
 */
export const WallList = ({
  seats,
  opened,
  held,
  focusIn,
  focused,
  frozen,
  simple = NO_SIMPLE,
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
  /** The tiles whose request a compact card shows whole: their row is taller. */
  readonly simple?: ReadonlySet<string>
  readonly actions: TileActions
  readonly quiet: QuietControl
  /** An arrow moved the focus to `id`. */
  readonly onFocusTile: (id: string) => void
  /** Space went down on the tile `id` that has the focus: a press, held or typed. */
  readonly onSpace: (id: string) => void
}) => {
  const box = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<Size>(UNMEASURED)
  const [scrollTop, setScrollTop] = useState(0)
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

  const open = useMemo(
    () => new Set([opened.hand, opened.glance].filter((id): id is string => id !== null)),
    [opened.hand, opened.glance],
  )
  const { rows: laid, total } = useMemo(
    () => layOut(rowsOf(seats, open, simple), size.height),
    [seats, open, simple, size.height],
  )
  const placed = useMemo(
    () =>
      laid.map((row, index): Placed => ({ id: row.id, seat: row.seat, column: 1, row: index + 1 })),
    [laid],
  )
  const tabStop =
    focused !== null && laid.some((row) => row.id === focused) ? focused : (laid[0]?.id ?? null)
  const kept = useMemo(
    () => new Set([...open, ...(tabStop === null ? [] : [tabStop])]),
    [open, tabStop],
  )
  const mounted = mountedOf(laid, { scrollTop, height: size.height }, kept)
  const ordered = mounted.toSorted((a, b) => (a.id < b.id ? -1 : 1))
  const indexOf = new Map(laid.map((row, index) => [row.id, index] as const))

  const laidRef = useRef(laid)
  laidRef.current = laid
  const heightRef = useRef(size.height)
  heightRef.current = size.height
  /** Scrolls the row `id` into the box with the least move. */
  const show = useCallback((id: string | null) => {
    const element = box.current
    const row = laidRef.current.find((one) => one.id === id)
    if (element === null || row === undefined) return
    const next = scrollToShow(row, element.scrollTop, heightRef.current)
    if (next === element.scrollTop) return
    element.scrollTop = next
    setScrollTop(next)
  }, [])
  // What opens, by my hand or a glance, and what takes the focus, comes into the box.
  useLayoutEffect(() => show(opened.glance), [opened.glance, show])
  useLayoutEffect(() => show(opened.hand), [opened.hand, show])
  useLayoutEffect(() => show(focused), [focused, show])

  // An arrow led to a row that was not mounted yet: it takes the focus once it is.
  const wanted = useRef<string | null>(null)
  useLayoutEffect(() => {
    const id = wanted.current
    if (id === null) return
    const element = box.current?.querySelector<HTMLElement>(`[data-tile="${CSS.escape(id)}"]`)
    if (element === null || element === undefined) return
    wanted.current = null
    element.focus({ preventScroll: true })
  })
  const focusRow = useCallback(
    (id: string) => {
      wanted.current = id
      show(id)
      onFocusTile(id)
    },
    [show, onFocusTile],
  )
  const onKeyDown = onWallKeyDown({ placed, actions, onFocusTile: focusRow, onSpace })
  const count = Math.max(9, seats.length)

  return (
    // biome-ignore lint/a11y/useSemanticElements: one column of rows placed by their seat, of which only those near the box are mounted.
    <div
      ref={box}
      role="grid"
      aria-colcount={1}
      aria-rowcount={laid.length}
      onKeyDown={onKeyDown}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      className="relative min-h-0 flex-1 overflow-y-auto"
    >
      <div className="relative" style={{ height: total }}>
        {ordered.map((row) => (
          <TileFrame
            key={row.id}
            id={row.id}
            seat={row.seat}
            column={1}
            row={(indexOf.get(row.id) ?? 0) + 1}
            top={row.top}
            height={row.height}
            open={open.has(row.id)}
            bySize={false}
            marksRead={row.id === opened.hand}
            glimpse={false}
            held={row.id === held}
            focus={focusIn !== null && row.id === focusIn.id ? focusIn.focus : null}
            focused={row.id === tabStop}
            frozen={frozen}
            seats={count}
            actions={actions}
            quiet={quiet}
          />
        ))}
      </div>
    </div>
  )
}
