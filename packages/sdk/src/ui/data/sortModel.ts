/**
 * The order of a sortable list, as data: where rows land when they move, what a list shows while a
 * move is under way and the server's order arrives, and where a move put them. Pure.
 */

/** Where moved rows land: their place in the new order and the rows on each side of them there. */
export interface MovedTo {
  /** The place of the first moved row in the new order, from 0. */
  readonly index: number
  /** The row just above them, `null` at the top. */
  readonly before: string | null
  /** The row just below them, `null` at the bottom. */
  readonly after: string | null
}

/**
 * `ids` with the rows of `moving` taken out and put back together, in their order in `ids`, at
 * `index` of the result (clamped to the list). An id of `moving` that `ids` does not hold is left out.
 */
export const movedTo = (
  ids: ReadonlyArray<string>,
  moving: ReadonlyArray<string>,
  index: number,
): ReadonlyArray<string> => {
  const set = new Set(moving)
  const block = ids.filter((id) => set.has(id))
  if (block.length === 0) return ids
  const rest = ids.filter((id) => !set.has(id))
  const at = Math.max(0, Math.min(rest.length, Math.trunc(index)))
  const next = [...rest.slice(0, at), ...block, ...rest.slice(at)]
  return next.every((id, place) => id === ids[place]) ? ids : next
}

/** How many rows of `ids` that do not move come before the first (or the last) moving one. */
const restBefore = (
  ids: ReadonlyArray<string>,
  moving: ReadonlyArray<string>,
  which: "first" | "last",
): number => {
  const set = new Set(moving)
  const places = ids.flatMap((id, place) => (set.has(id) ? [place] : []))
  const place = which === "first" ? places[0] : places[places.length - 1]
  if (place === undefined) return 0
  return ids.slice(0, place).filter((id) => !set.has(id)).length
}

/** The rows one place up: gathered just above the first of them. */
export const movedUp = (ids: ReadonlyArray<string>, moving: ReadonlyArray<string>) =>
  movedTo(ids, moving, restBefore(ids, moving, "first") - 1)

/** The rows one place down: gathered just below the row that followed the last of them. */
export const movedDown = (ids: ReadonlyArray<string>, moving: ReadonlyArray<string>) =>
  movedTo(ids, moving, restBefore(ids, moving, "last") + 1)

/**
 * Where `moving` sits in `ids` (an order where they are together, as `movedTo` gives it): the place
 * of the first and the rows around them. `index` is -1 when none of them is there.
 */
export const neighboursOf = (
  ids: ReadonlyArray<string>,
  moving: ReadonlyArray<string>,
): MovedTo => {
  const set = new Set(moving)
  const index = ids.findIndex((id) => set.has(id))
  if (index === -1) return { index: -1, before: null, after: null }
  let end = index
  while (end < ids.length && set.has(ids[end] as string)) end += 1
  return { index, before: ids[index - 1] ?? null, after: ids[end] ?? null }
}

/**
 * What a list shows while `lifted` rows move (lifted, or saved and not confirmed yet) and the
 * server's order `next` arrives: `next`, the lifted rows still in it kept together after the row
 * they followed in `shown` (at the top when none is left). Rows that left are gone, new ones in their
 * place of `next`; with nothing lifted, `next` itself.
 */
export const keptOrder = (
  shown: ReadonlyArray<string>,
  next: ReadonlyArray<string>,
  lifted: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const present = new Set(next)
  const block = shown.filter((id) => lifted.includes(id) && present.has(id))
  if (block.length === 0) return next
  const moving = new Set(block)
  const rest = next.filter((id) => !moving.has(id))
  const first = shown.indexOf(block[0] as string)
  // The row the block followed in what was shown, among those still in the list.
  const anchor = shown
    .slice(0, first)
    .reverse()
    .find((id) => present.has(id) && !moving.has(id))
  const at = anchor === undefined ? 0 : rest.indexOf(anchor) + 1
  const kept = [...rest.slice(0, at), ...block, ...rest.slice(at)]
  return kept.every((id, place) => id === next[place]) ? next : kept
}
