import { GAP } from "./cells.ts"

/** What an open tile wants of its column and its row. */
export const OPEN = { width: 640, height: 560 } as const

/** The least a squeezed track keeps. */
export const LEAST = { width: 120, height: 56 } as const

/**
 * The sizes of `count` tracks of one axis in `room` pixels, those of `opened` (2 at most) stretched
 * toward `want`, the others squeezed, never under `least` while the room allows it. Called once
 * for the columns, once for the rows. Pure.
 */
export const tracksOf = (input: {
  readonly count: number
  readonly room: number
  readonly opened: ReadonlyArray<number>
  readonly want: number
  readonly least: number
}): ReadonlyArray<number> => {
  const { count, room, want, least } = input
  if (count === 0) return []
  const space = room - GAP * (count - 1)
  const each = space / count
  const opened = new Set(input.opened.filter((track) => track >= 0 && track < count))
  const others = count - opened.size
  if (opened.size === 0 || others === 0 || each >= want)
    return Array.from({ length: count }, () => each)
  const large = Math.max(each, Math.min(want, (space - others * least) / opened.size))
  const small = (space - opened.size * large) / others
  return Array.from({ length: count }, (_, track) => (opened.has(track) ? large : small))
}
