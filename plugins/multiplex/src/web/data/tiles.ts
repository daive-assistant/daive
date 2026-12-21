import type { NavBadge } from "@daive/sdk/web"
import { heldSessionsAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { MultiplexMessages } from "../../messages.ts"
import { sessionTileOf, type WallTile } from "../model/sessionTiles.ts"

/**
 * The wall's clock for what leaves by itself (a session never started): set by the page's one
 * timer, so that nothing here reads the time.
 */
export const wallClockAtom = Atom.writable(
  (): number => Date.now(),
  (ctx, now: number) => ctx.setSelf(now),
).pipe(Atom.keepAlive)

/** One tile per session Daive holds, as `sessionTileOf` makes it. */
export const tilesAtom = Atom.make((get) => {
  const now = get(wallClockAtom)
  return AsyncResult.map(
    get(heldSessionsAtom),
    (sessions): ReadonlyArray<WallTile> =>
      sessions.flatMap((session) => {
        const tile = sessionTileOf(session, now)
        return tile === null ? [] : [tile]
      }),
  )
})

/** Two tiles that show the same: what is drawn depends on nothing else. */
const sameTile = (a: WallTile | null, b: WallTile | null): boolean =>
  a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b))

/**
 * One tile, by its node: it changes only when that tile does, so that one session that moves
 * redraws one tile. `null` once it is gone.
 */
export const tileAtom = Atom.family((id: string) =>
  Atom.make((get): WallTile | null => {
    const tiles = get(tilesAtom)
    return AsyncResult.isSuccess(tiles)
      ? (tiles.value.find((tile) => tile.id === id) ?? null)
      : null
  }).pipe(Atom.withEquality(sameTile)),
)

/** How many tiles work and how many need me. */
export interface WallCounts {
  readonly working: number
  readonly needsMe: number
}

/** The counts of the header and the menu, changed only when one of them does. */
export const countsAtom = Atom.make((get): WallCounts | null => {
  const tiles = get(tilesAtom)
  if (!AsyncResult.isSuccess(tiles)) return null
  return {
    working: tiles.value.filter((tile) => tile.state === "working").length,
    needsMe: tiles.value.filter((tile) => tile.state === "needsMe").length,
  }
}).pipe(
  Atom.withEquality(
    (a: WallCounts | null, b: WallCounts | null) =>
      a === b || (a !== null && b !== null && a.working === b.working && a.needsMe === b.needsMe),
  ),
)

/** The menu's count: what needs me, else what works; nothing when neither. */
export const badgeAtom = Atom.make((get): NavBadge | null => {
  const tiles = get(tilesAtom)
  if (AsyncResult.isFailure(tiles)) {
    return { count: 0, tone: "neutral", unreadable: MultiplexMessages.text("loadFailed") }
  }
  const counts = get(countsAtom)
  if (counts === null) return null
  if (counts.needsMe > 0) return { count: counts.needsMe, tone: "waiting" }
  return counts.working > 0 ? { count: counts.working, tone: "neutral" } : null
})
