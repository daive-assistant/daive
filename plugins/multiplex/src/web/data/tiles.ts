import { isSleeping, type Session, type WorkNode, type WorkRoot } from "@daive/sdk/contracts"
import type { NavBadge } from "@daive/sdk/web"
import { heldSessionsAtom, workAtom } from "@daive/sdk/web"
import { Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { MultiplexMessages } from "../../messages.ts"
import {
  heldRunsOf,
  idleOf,
  sameIdle,
  tilesOf,
  type WallTile,
  withSession,
} from "../model/roots.ts"
import { KEPT } from "../model/seats.ts"

/**
 * The wall's clock for what leaves by itself (a session never started): set by the page's one
 * timer. Only the first time a tile is seen idle reads the time of now.
 */
export const wallClockAtom = Atom.writable(
  (): number => Date.now(),
  (ctx, now: number) => ctx.setSelf(now),
).pipe(Atom.keepAlive)

/** The tree the wall reads: what lives, and what ended less than `KEPT` ago (a tile never seen). */
const LIVE: WorkRoot = { _tag: "Live", recentMs: KEPT }

/** The work the wall shows, `WatchWork { root: Live }`: one stream. */
export const liveWorkAtom = workAtom(LIVE)

/** The roots of the work as tiles, the runs held in the queue, and since when each tile is idle. */
export interface Roots {
  readonly tiles: ReadonlyArray<WallTile>
  readonly held: ReadonlyArray<WorkNode>
  /** Kept for this tab only: after a reload it starts again, and a tile stays longer, never less. */
  readonly idle: ReadonlyMap<string, number>
}

const NO_IDLE: ReadonlyMap<string, number> = new Map()

/** The tiles of `nodes`, each session's root told what its session says. */
const tilesNow = (
  nodes: ReadonlyArray<WorkNode>,
  sessions: ReadonlyMap<string, Session>,
  idle: ReadonlyMap<string, number>,
  now: number,
): ReadonlyArray<WallTile> =>
  tilesOf(nodes, idle).flatMap((tile) => {
    const session = tile.id.startsWith("session:")
      ? sessions.get(tile.id.slice("session:".length))
      : undefined
    const told = session === undefined ? tile : withSession(tile, session, idle, now)
    return told === null || (told.until !== undefined && now >= told.until) ? [] : [told]
  })

/**
 * One tile per root of the work (`tilesOf`), a session's told what its session says: the tree is
 * read once, and the sessions the shell already follows. `idle` is kept here, per tab: the first
 * time a tile was seen waiting on something else than me (an asleep one gives its seat back at
 * once).
 */
export const rootsAtom = Atom.make((get): AsyncResult.AsyncResult<Roots, unknown> => {
  const now = get(wallClockAtom)
  const both = AsyncResult.all([get(liveWorkAtom), get(heldSessionsAtom)] as const)
  if (!AsyncResult.isSuccess(both)) return both as AsyncResult.AsyncResult<never, unknown>
  const [work, list] = both.value
  const before = Option.match(get.self<AsyncResult.AsyncResult<Roots, unknown>>(), {
    onNone: () => NO_IDLE,
    onSome: (result) => (AsyncResult.isSuccess(result) ? result.value.idle : NO_IDLE),
  })
  const nodes = [...work.values()]
  const sessions = new Map(list.map((session) => [session.id, session] as const))
  const first = tilesNow(nodes, sessions, before, now)
  const asleep = new Set(
    first.flatMap((tile) => {
      const session = tile.session === null ? undefined : sessions.get(tile.session)
      return session !== undefined && isSleeping(session.sleep) ? [tile.id] : []
    }),
  )
  const next = idleOf(before, first, asleep, Date.now())
  const idle = sameIdle(before, next) ? before : next
  return AsyncResult.success({
    tiles: idle === before ? first : tilesNow(nodes, sessions, idle, now),
    held: heldRunsOf(nodes),
    idle,
  })
}).pipe(Atom.keepAlive)

/** One tile per root of the work: a session, a run, with what they started inside. */
export const tilesAtom = Atom.make((get) =>
  AsyncResult.map(get(rootsAtom), (roots): ReadonlyArray<WallTile> => roots.tiles),
)

/** The runs held in the queue (`Up next`), changed only when one comes, goes or changes. */
export const heldAtom = Atom.make((get): ReadonlyArray<WorkNode> => {
  const roots = get(rootsAtom)
  return AsyncResult.isSuccess(roots) ? roots.value.held : []
}).pipe(
  Atom.withEquality(
    (a: ReadonlyArray<WorkNode>, b: ReadonlyArray<WorkNode>) =>
      a === b || JSON.stringify(a) === JSON.stringify(b),
  ),
)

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
