import {
  plainLine,
  type Session,
  sessionActivityOf,
  type Text,
  type WorkNode,
} from "@daive/sdk/contracts"
import { literal, t } from "@daive/sdk/i18n"
import { MultiplexMessages } from "../../messages.ts"
import { LINGER, type Tile, type TileState } from "./seats.ts"

/** How much of a title a tile shows. */
export const TITLE_MAX = 120

/** What a tile shows of its node, beyond what the seating reads. */
export interface WallTile extends Tile {
  readonly title: Text
  /** Where it works: its folder's name, its branch. */
  readonly detail: Text | null
  /** Why it waits, fails or stopped, as Daive says it. */
  readonly why: Text | null
  /**
   * Its direct children, in the order they started: what a run or a session started under it; a
   * run's own session stands for the run, its children for the run's. None for a session alone.
   */
  readonly children: ReadonlyArray<WorkNode>
  /** The child that speaks for the tile; `null`: the node itself. */
  readonly face: string | null
  /**
   * The session it speaks with when it opens: its own (a session's tile), the one a run opened
   * for itself; `null` for a run without one (a script), which opens as a run.
   */
  readonly session: string | null
  /** Its page. */
  readonly href: string
  /** A word of its own for its state (`New`), else its state's. */
  readonly word?: Text
  /** When it leaves whatever I saw of it (a session never started, `LINGER` after it was made). */
  readonly until?: number
}

const SESSION_PREFIX = "session:"

/** The node of a session on the wall. */
export const sessionNode = (session: string): string => `${SESSION_PREFIX}${session}`

/** The session a node is, `null` for a run. */
export const sessionOfNode = (node: string): string | null =>
  node.startsWith(SESSION_PREFIX) ? node.slice(SESSION_PREFIX.length) : null

/** The name of a folder: the last part of its path. */
const folderName = (path: string): string =>
  path
    .split("/")
    .filter((part) => part !== "")
    .at(-1) ?? path

/** Where a session works: its folder, and its branch when it has a worktree. */
const detailOf = (session: Session): Text => {
  const folder = plainLine(folderName(session.worktree?.path ?? session.cwd), 60)
  const branch = session.worktree === null ? null : plainLine(session.worktree.branch, 60)
  return literal(branch === null ? folder : `${folder} · ${branch}`)
}

/** Why a session waits for a place: as many at work as Daive lets work at once. */
const placeWhy = (atOnce: number): Text => t("core.sessions.tooManyProcesses", { max: atOnce })

const ended: Readonly<Record<"ready" | "failed" | "interrupted", TileState>> = {
  ready: "done",
  failed: "failed",
  interrupted: "stopped",
}

/**
 * The tile of a session, before the work's roots: none for a plugin's panel (an author), nor for
 * a session never started once `LINGER` went by since it was made. Pure.
 */
export const sessionTileOf = (session: Session, now: number): WallTile | null => {
  if (session.origin?.panel === true) return null
  const base = {
    id: sessionNode(session.id),
    startedAt: session.createdAt,
    idleSince: null,
    title: literal(plainLine(session.title, TITLE_MAX)),
    detail: detailOf(session),
    why: null,
    children: [],
    face: null,
    session: session.id,
    href: `/sessions/${encodeURIComponent(session.id)}`,
  } satisfies Omit<WallTile, "state" | "endedAt">
  const activity = sessionActivityOf(session)
  const awaits = session.awaitsPlace ?? null
  // A first message that waits for a place is no new session: it waits, and says why.
  if (!session.started && activity !== "waiting" && awaits === null) {
    const until = session.createdAt + LINGER
    if (now >= until) return null
    return {
      ...base,
      state: "done",
      endedAt: session.createdAt,
      word: MultiplexMessages.text("fresh"),
      until,
    }
  }
  switch (activity) {
    case "waiting":
      return { ...base, state: "needsMe", endedAt: null }
    case "working":
      return awaits === null
        ? { ...base, state: "working", endedAt: null }
        : { ...base, state: "waiting", endedAt: null, why: placeWhy(awaits.atOnce) }
    case "asleep":
      return { ...base, state: "waiting", endedAt: null }
    case "ready":
    case "failed":
    case "interrupted":
      return awaits === null
        ? { ...base, state: ended[activity], endedAt: session.updatedAt }
        : { ...base, state: "waiting", endedAt: null, why: placeWhy(awaits.atOnce) }
  }
}
