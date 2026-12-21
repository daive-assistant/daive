import type { AttentionItem, AttentionSource } from "@daive/sdk/contracts"
import type { WallTile } from "./sessionTiles.ts"

/** How long a followed tile stays open before the wall may move on to another that did not ask me. */
export const DWELL = 12_000

/** How recently a tile moved to be followed for it. */
export const RECENT = 60_000

/** How long the wall leaves following alone after I touched the mouse or the keyboard. */
export const FOLLOW_CALM = 20_000

/** The tile followed now, and since when. */
export interface Followed {
  readonly id: string
  readonly since: number
}

/**
 * The tile to follow: the current one while it needs me; else the first that needs me (the order
 * of the desk); else the current one for `DWELL`; else what moved last within a minute; else the
 * current one. `needs` is in that order. Pure.
 */
export const followNext = (input: {
  readonly current: Followed | null
  readonly needs: ReadonlyArray<string>
  readonly moved: ReadonlyArray<{ readonly id: string; readonly at: number }>
  readonly now: number
}): string | null => {
  const { current, needs, moved, now } = input
  if (current !== null && needs.includes(current.id)) return current.id
  const first = needs[0]
  if (first !== undefined) return first
  if (current !== null && now - current.since < DWELL) return current.id
  let last: { readonly id: string; readonly at: number } | null = null
  for (const one of moved) {
    if (now - one.at <= RECENT && (last === null || one.at > last.at)) last = one
  }
  return last === null ? (current?.id ?? null) : last.id
}

/** What is followed once `next` is chosen: the same tile keeps its `since`. Pure. */
export const followedAfter = (
  current: Followed | null,
  next: string | null,
  now: number,
): Followed | null =>
  next === null
    ? null
    : current !== null && current.id === next
      ? current
      : { id: next, since: now }

/** The node a line of the desk is about, `null` when it is about no session nor run. */
const nodeOf = (source: AttentionSource): string | null => {
  switch (source._tag) {
    case "Request":
    case "Review":
      return `session:${source.session}`
    case "Session":
      return `session:${source.id}`
    case "Run":
      return `run:${source.id}`
    default:
      return null
  }
}

/** Whether `node` is the tile, its own session, or one of its children. */
const holds = (tile: WallTile, node: string): boolean =>
  tile.id === node ||
  (tile.session !== null && node === `session:${tile.session}`) ||
  tile.children.some((child) => child.id === node)

/**
 * The tiles that need me, in the order of the desk: by the first of its lines that is about the
 * tile, its session or one of its children; those no line names come after, in the order of the
 * tiles. Pure.
 */
export const needsOrder = (
  tiles: ReadonlyArray<WallTile>,
  items: ReadonlyArray<Pick<AttentionItem, "source">>,
): ReadonlyArray<string> => {
  const needing = tiles.filter((tile) => tile.state === "needsMe")
  const rank = (tile: WallTile): number => {
    const at = items.findIndex((item) => {
      const node = nodeOf(item.source)
      return node !== null && holds(tile, node)
    })
    return at === -1 ? Number.POSITIVE_INFINITY : at
  }
  return needing
    .map((tile, index) => ({ id: tile.id, rank: rank(tile), index }))
    .toSorted((a, b) => (a.rank === b.rank ? a.index - b.index : a.rank < b.rank ? -1 : 1))
    .map((one) => one.id)
}

/** The tile `.` opens after `current` (the one opened by hand): the first, then the next, around. Pure. */
export const nextNeeding = (
  order: ReadonlyArray<string>,
  current: string | null,
): string | null => {
  const at = current === null ? -1 : order.indexOf(current)
  return order[at === -1 ? 0 : (at + 1) % order.length] ?? null
}

/**
 * When each tile last moved, from what the tiles showed new (`shown`) and from when they ended:
 * the latest of both. Pure.
 */
export const movedOf = (
  tiles: ReadonlyArray<Pick<WallTile, "id" | "endedAt">>,
  shown: ReadonlyArray<{ readonly id: string; readonly at: number }>,
): ReadonlyArray<{ readonly id: string; readonly at: number }> => {
  const known = new Set(tiles.map((tile) => tile.id))
  const latest = new Map<string, number>()
  const note = (id: string, at: number) => {
    if (known.has(id) && at > (latest.get(id) ?? Number.NEGATIVE_INFINITY)) latest.set(id, at)
  }
  for (const tile of tiles) if (tile.endedAt !== null) note(tile.id, tile.endedAt)
  for (const one of shown) note(one.id, one.at)
  return [...latest].map(([id, at]) => ({ id, at }))
}
