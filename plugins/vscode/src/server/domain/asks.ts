/**
 * What a window of VS Code asks of Daive, and who takes it: which page, which sessions, the text
 * that lands in my message. Paths are absolute and resolved (links followed). Pure.
 */

/** How many sessions of its folder a window knows, the latest first. */
export const WINDOW_SESSIONS = 4

/** A control character: never in a mention's file. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: what it refuses
const CONTROL = /[\u0000-\u001f\u007f]/

/** Whether `path` is `folder` or inside it. */
export const isWithin = (folder: string, path: string): boolean => {
  const root = folder.replace(/\/+$/, "")
  return path === root || path.startsWith(`${root}/`)
}

/**
 * The folder of `folders` (a window's) that holds `target`: the first `target` is in; `null` when
 * none.
 */
export const folderHolding = (folders: ReadonlyArray<string>, target: string): string | null =>
  folders.find((folder) => isWithin(folder, target)) ?? null

/**
 * The first of a window's folders this Daive holds: one in or under a workspace, a worktree or a
 * session's folder (`held`); `null` when it holds none, and says `Bye`.
 */
export const heldFolderOf = (
  folders: ReadonlyArray<string>,
  held: ReadonlyArray<string>,
): string | null => folders.find((folder) => held.some((one) => isWithin(one, folder))) ?? null

/** A session as a window's list reads it. */
export interface SessionPlace {
  readonly id: string
  readonly cwd: string
  readonly updatedAt: number
}

/**
 * The sessions held in `folder`, the latest first, `WINDOW_SESSIONS` at most: those working in it,
 * under it, or in a folder it is under.
 */
export const sessionsIn = (
  folder: string,
  sessions: ReadonlyArray<SessionPlace>,
): ReadonlyArray<string> =>
  sessions
    .filter((session) => isWithin(folder, session.cwd) || isWithin(session.cwd, folder))
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, WINDOW_SESSIONS)
    .map((session) => session.id)

/**
 * What `⌥D` writes in my message: `@<path from the folder>#<from>-<to> ` (`#<line> ` for one
 * line), `(turn N) ` after it when the lines are a turn's. `null` for a file outside the folder or
 * whose name holds a control character, and for lines that are not lines.
 */
export const mentionOf = (
  folder: string,
  file: string,
  from: number,
  to: number,
  turn: number | null,
): string | null => {
  const root = folder.replace(/\/+$/, "")
  const absolute = file.startsWith("/") ? file : `${root}/${file}`
  if (CONTROL.test(absolute) || !isWithin(root, absolute) || absolute === root) return null
  if (absolute.split("/").some((part) => part === "..")) return null
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return null
  const lines = from === to ? `${from}` : `${from}-${to}`
  const relative = absolute.slice(root.length + 1)
  return `@${relative}#${lines} ${turn === null ? "" : `(turn ${turn}) `}`
}

/** A page of Daive that listens for asks (`WatchEditorAsks`). */
export interface PageClient {
  readonly client: string
  /** How many of its streams are open now. */
  readonly open: number
  /** When it last sent `Focused`; `null` when it never did. */
  readonly focusedAt: number | null
  /** When its latest stream opened. */
  readonly openedAt: number
}

/**
 * The page that takes an ask: the last that sent `Focused`, while its stream is open; else the one
 * whose stream opened last and is still open; `null` when none listens.
 */
export const takerOf = (clients: ReadonlyArray<PageClient>): string | null => {
  const listening = clients.filter((client) => client.open > 0)
  const focused = listening
    .filter((client) => client.focusedAt !== null)
    .toSorted((a, b) => (b.focusedAt ?? 0) - (a.focusedAt ?? 0))[0]
  if (focused !== undefined) return focused.client
  return listening.toSorted((a, b) => b.openedAt - a.openedAt)[0]?.client ?? null
}
