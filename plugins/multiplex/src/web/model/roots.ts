import {
  type HoldReason,
  isWorkAlive,
  plainLine,
  QueueMessages,
  type Session,
  type Text,
  type WorkNode,
  workRefOf,
  workUnder,
} from "@daive/sdk/contracts"
import { isLiteral, literal } from "@daive/sdk/i18n"
import { MultiplexMessages } from "../../messages.ts"
import { DOZE, LINGER, leavesAt, type TileState } from "./seats.ts"
import { sessionTileOf, TITLE_MAX, type WallTile } from "./sessionTiles.ts"
import type { Wall } from "./wall.ts"

export type { WallTile } from "./sessionTiles.ts"

/** What a node is, by its id: `null` for an id of no known shape. */
const tagOf = (node: Pick<WorkNode, "id">) => workRefOf(node.id)?._tag ?? null

/** Oldest first, then by id: the order the work started in. */
const byStart = (a: WorkNode, b: WorkNode): number =>
  a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A text from outside on one line: a title, a command. */
const plain = (text: Text): Text =>
  isLiteral(text) ? literal(plainLine(text.literal, TITLE_MAX)) : text

const isAlive = (state: TileState): boolean =>
  state === "working" || state === "needsMe" || state === "waiting"

/** A run's own session: the one session among its direct children, which stands for it. */
const ownSessionOf = (root: WorkNode, kids: ReadonlyArray<WorkNode>): WorkNode | null => {
  if (tagOf(root) !== "Run") return null
  const sessions = kids.filter((kid) => tagOf(kid) === "Session")
  return sessions.length === 1 ? (sessions[0] ?? null) : null
}

/** The state of a tile: needs me if a node of its tree does; else works if one does; else its root's. */
const stateOf = (tree: ReadonlyArray<WorkNode>, root: WorkNode): TileState => {
  if (tree.some((node) => node.state === "needsMe")) return "needsMe"
  if (tree.some((node) => node.state === "working")) return "working"
  // A session never started: done, `New`, until `LINGER` went by.
  return root.state === "held" ? "done" : root.state
}

/**
 * The child that speaks for a tile: `kept` while it is still a child (a tile open keeps its face);
 * else the oldest that needs me; else the one at work that started last; else the last that ended.
 * `null`: no child. Pure.
 */
export const faceOf = (tile: Pick<WallTile, "children">, kept: string | null): string | null => {
  const { children } = tile
  if (kept !== null && children.some((child) => child.id === kept)) return kept
  const needs = children.find((child) => child.state === "needsMe")
  if (needs !== undefined) return needs.id
  const working = children.filter((child) => child.state === "working")
  const last = working.at(-1)
  if (last !== undefined) return last.id
  const ended = children
    .filter((child) => child.endedAt !== null)
    .toSorted((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0) || byStart(a, b))
  return ended.at(-1)?.id ?? null
}

/**
 * The tree of the work as tiles: one per root (a run or a session), its direct children inside
 * (a run's own session standing for the run, its children for the run's), what needs me first.
 * A run held in the queue is no tile (`Up next`); a task or a step never is, only a mark. `idle`:
 * since when each tile waits on something else than me, as this tab first saw it. Pure.
 */
export const tilesOf = (
  nodes: ReadonlyArray<WorkNode>,
  idle: ReadonlyMap<string, number>,
): ReadonlyArray<WallTile> => {
  const byId = new Map(nodes.map((node) => [node.id, node] as const))
  const kids = new Map<string, Array<WorkNode>>()
  for (const node of nodes) {
    if (node.parent === null || !byId.has(node.parent)) continue
    const list = kids.get(node.parent) ?? []
    list.push(node)
    kids.set(node.parent, list)
  }
  const childrenOf = (id: string): ReadonlyArray<WorkNode> => (kids.get(id) ?? []).toSorted(byStart)
  return nodes
    .filter((node) => node.parent === null || !byId.has(node.parent))
    .toSorted(byStart)
    .flatMap((root): ReadonlyArray<WallTile> => {
      const tag = tagOf(root)
      if (tag !== "Run" && tag !== "Session") return []
      if (tag === "Run" && root.state === "held") return []
      const direct = childrenOf(root.id)
      const own = ownSessionOf(root, direct)
      const children = (
        own === null
          ? direct
          : [...direct.filter((kid) => kid.id !== own.id), ...childrenOf(own.id)].toSorted(byStart)
      ).map((kid) => ({ ...kid, title: plain(kid.title) }))
      const tree = [...workUnder(byId, root.id)].flatMap((id) => {
        const node = byId.get(id)
        return node === undefined ? [] : [node]
      })
      const state = stateOf(tree, root)
      const fresh = tag === "Session" && root.state === "held" && state === "done"
      const session =
        tag === "Session"
          ? root.id.slice("session:".length)
          : own === null
            ? null
            : own.id.slice("session:".length)
      const base: WallTile = {
        id: root.id,
        state,
        startedAt: root.startedAt,
        endedAt: isAlive(state) ? null : fresh ? root.startedAt : (root.endedAt ?? root.startedAt),
        idleSince: state === "waiting" ? (idle.get(root.id) ?? null) : null,
        title: plain(root.title),
        detail: root.detail === null ? null : plain(root.detail),
        why: root.why,
        children,
        face: null,
        session,
        href:
          root.href ??
          (tag === "Session" ? `/sessions/${session}` : `/runs/${root.id.slice("run:".length)}`),
      }
      const tile: WallTile = fresh
        ? {
            ...base,
            word: MultiplexMessages.text("fresh"),
            until: root.startedAt + LINGER,
          }
        : base
      return [{ ...tile, face: faceOf(tile, null) }]
    })
}

/**
 * The tile of a session's root, told what its session says beyond its node: where it works, a
 * turn that waits for a place and why, `New`; none for a plugin's panel nor for a session never
 * started once `LINGER` went by. Its tree still decides first: what needs me, what works. Pure.
 */
export const withSession = (
  tile: WallTile,
  session: Session,
  idle: ReadonlyMap<string, number>,
  now: number,
): WallTile | null => {
  const own = sessionTileOf(session, now)
  if (own === null) return null
  const state: TileState =
    tile.state === "needsMe" || own.state === "needsMe"
      ? "needsMe"
      : tile.state === "working" || own.state === "working"
        ? "working"
        : own.state
  const mine = state === own.state
  const { word: _word, until: _until, ...rest } = tile
  return {
    ...rest,
    state,
    title: own.title,
    detail: own.detail,
    why: own.why ?? tile.why,
    endedAt: isAlive(state) ? null : mine ? own.endedAt : tile.endedAt,
    idleSince: state === "waiting" ? (idle.get(tile.id) ?? null) : null,
    ...(mine && own.word !== undefined ? { word: own.word } : {}),
    ...(mine && own.until !== undefined ? { until: own.until } : {}),
  }
}

/**
 * Since when each tile waits on something else than me, as this tab saw it first: kept from
 * `before` while it still waits, `now` for a new one, and `DOZE` before `now` for one asleep, so
 * that it gives its seat back at once. What no longer waits is forgotten. Pure.
 */
export const idleOf = (
  before: ReadonlyMap<string, number>,
  tiles: ReadonlyArray<Pick<WallTile, "id" | "state">>,
  asleep: ReadonlySet<string>,
  now: number,
): ReadonlyMap<string, number> => {
  const idle = new Map<string, number>()
  for (const tile of tiles) {
    if (tile.state !== "waiting") continue
    idle.set(tile.id, before.get(tile.id) ?? (asleep.has(tile.id) ? now - DOZE : now))
  }
  return idle
}

/** Whether two idle maps hold the same. */
export const sameIdle = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean =>
  a.size === b.size && [...a].every(([id, at]) => b.get(id) === at)

/**
 * What rests on the shelf as `Asleep`: a tile that waits on something else than me, with nothing
 * at work under it, past `DOZE` (one asleep at once). It took its seat back when it wakes. Pure.
 */
export const restingOf = (
  wall: Wall,
  tiles: ReadonlyArray<WallTile>,
  now: number,
): ReadonlyArray<WallTile> =>
  tiles.filter(
    (tile) =>
      tile.endedAt === null &&
      tile.idleSince !== null &&
      tile.state === "waiting" &&
      !wall.off.includes(tile.id) &&
      now >= leavesAt(wall, tile),
  )

/** The runs held in the queue, the oldest first: no tile, `Up next`. Pure. */
export const heldRunsOf = (nodes: ReadonlyArray<WorkNode>): ReadonlyArray<WorkNode> =>
  nodes.filter((node) => tagOf(node) === "Run" && node.state === "held").toSorted(byStart)

/** How many of a tile's children are done, of how many: `2 of 4 done`. Pure. */
export const doneOf = (
  children: ReadonlyArray<Pick<WorkNode, "state">>,
): { readonly done: number; readonly total: number } => ({
  done: children.filter((child) => child.state === "done").length,
  total: children.length,
})

/** Whether a child is a session: open in its tile, it shows its conversation. */
export const isSessionNode = (node: Pick<WorkNode, "id">): boolean => tagOf(node) === "Session"

/** Whether a child still lives (its mark counts as not done yet). */
export const childLives = (node: Pick<WorkNode, "state">): boolean => isWorkAlive(node.state)

/**
 * Why a held run waits, as far as the wall can say it: what its hold notes, its plugin gone, the
 * places taken, the time it waits for; `null` for what only the queue's page says. Pure.
 */
export const heldWhyOf = (reasons: ReadonlyArray<HoldReason>, node: WorkNode): Text | null => {
  for (const reason of reasons) {
    switch (reason._tag) {
      case "Approval":
      case "Unreachable":
        if (reason.note !== null) return reason.note
        break
      case "Later":
        return reason.note ?? MultiplexMessages.text("notBefore", { at: reason.at })
      case "KindMissing":
        return QueueMessages.text("kindMissing")
      case "Slot":
        if (!reason.alone) return MultiplexMessages.text("placesTaken", { count: reason.atOnce })
        break
      default:
        break
    }
  }
  return node.why
}

/** Whether Start now can start it: a run that waits for my go-ahead is approved on the queue's page. */
export const startable = (reasons: ReadonlyArray<HoldReason>): boolean =>
  !reasons.some((reason) => reason._tag === "Approval" || reason._tag === "KindMissing")
