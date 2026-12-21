import { Atom } from "effect/reactivity"
import { NOTHING_OPEN, type Opened } from "../model/opened.ts"
import { type Seating, seat, type Tile } from "../model/seats.ts"
import {
  decodeWall,
  emptyWall,
  encodeWall,
  FOLLOW_KEY,
  WALL_KEY,
  type Wall,
} from "../model/wall.ts"

/** What the wall is kept in: `localStorage` in a browser, a map in a test. */
export interface WallStorage {
  readonly getItem: (key: string) => string | null
  readonly setItem: (key: string, value: string) => void
}

/** This browser's `localStorage`, `null` where there is none (or it refuses to be read). */
export const browserStorage = (): WallStorage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

/** The wall kept in `storage`, or a new one made at `now`. */
export const readWall = (storage: WallStorage | null, now: number): Wall => {
  try {
    return decodeWall(storage?.getItem(WALL_KEY) ?? null, now)
  } catch {
    return emptyWall(now)
  }
}

/**
 * Keeps `wall` in `storage`, only when its text differs from the one kept: two tabs that seat the
 * same wall write it once. Whether it wrote.
 */
export const keepWall = (storage: WallStorage | null, wall: Wall): boolean => {
  if (storage === null) return false
  const text = encodeWall(wall)
  try {
    if (storage.getItem(WALL_KEY) === text) return false
    storage.setItem(WALL_KEY, text)
    return true
  } catch {
    return false
  }
}

/**
 * Seats `tiles` on the wall. At calm, on the wall kept (another tab's changes come in then), and
 * keeps the result; while I use the wall, on `mine`, whose geometry stays, kept in this tab only
 * until the calm, so that another tab's change is never written over. `seat` is deterministic:
 * tabs at calm compute the same wall, and the second writes nothing.
 */
export const settleWall = (
  storage: WallStorage | null,
  mine: Wall,
  tiles: ReadonlyArray<Tile>,
  at: { readonly now: number; readonly still: boolean; readonly open: ReadonlySet<string> },
): Seating => {
  const kept = at.still ? null : (storage?.getItem(WALL_KEY) ?? null)
  const base = kept === null ? mine : decodeWall(kept, at.now)
  const seating = seat(base, tiles, at)
  if (!at.still) keepWall(storage, seating.wall)
  return seating
}

/**
 * The wall of this browser, shared by its windows (`localStorage`, `daive.multiplex.wall`):
 * written where it changes, and only when its text differs from what is kept.
 */
export const wallAtom = Atom.writable(
  (): Wall => readWall(browserStorage(), Date.now()),
  (ctx, wall: Wall) => {
    keepWall(browserStorage(), wall)
    ctx.setSelf(wall)
  },
).pipe(Atom.keepAlive)

/** What this tab opened beyond the tiles' sizes: by my hand, by a glance. */
export const openedAtom = Atom.make<Opened>(NOTHING_OPEN)

/** What a tab keeps for itself alone: `sessionStorage` in a browser, a map in a test. */
export interface TabStorage {
  readonly getItem: (key: string) => string | null
  readonly setItem: (key: string, value: string) => void
  readonly removeItem: (key: string) => void
}

/** This tab's `sessionStorage`, `null` where there is none (or it refuses to be read). */
export const tabStorage = (): TabStorage | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage
  } catch {
    return null
  }
}

/** Whether this tab follows: `"1"` is kept, anything else (or nothing) is not. */
export const readFollow = (storage: TabStorage | null): boolean => {
  try {
    return storage?.getItem(FOLLOW_KEY) === "1"
  } catch {
    return false
  }
}

/** Keeps that this tab follows (`"1"`) or forgets it (nothing is kept). */
export const keepFollow = (storage: TabStorage | null, on: boolean): void => {
  try {
    if (on) storage?.setItem(FOLLOW_KEY, "1")
    else storage?.removeItem(FOLLOW_KEY)
  } catch {
    // A tab that cannot keep it follows for as long as it lives.
  }
}

/** Whether this tab follows (`sessionStorage`, `daive.multiplex.follow`): per tab, never shared. */
export const followAtom = Atom.writable(
  (): boolean => readFollow(tabStorage()),
  (ctx, on: boolean) => {
    keepFollow(tabStorage(), on)
    ctx.setSelf(on)
  },
).pipe(Atom.keepAlive)
