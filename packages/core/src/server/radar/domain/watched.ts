import { RADAR_LIMITS } from "@daive/sdk/contracts"

/**
 * The folders the radar watches, from the sessions I hold. Pure.
 *
 * A session's folder is the top of its checkout (a worktree, or the workspace's own folder). A
 * folder is awake when one of its sessions is: a turn under way, a process open, a request
 * waiting. 12 folders at most per workspace, the awake first, then the most recently updated; the
 * others are left out, counted.
 */

/** A session as the radar reads it: its folder's top already found. */
export interface WatchedSession {
  readonly id: string
  readonly workspace: string
  readonly folder: string
  readonly awake: boolean
  readonly updatedAt: number
}

export interface WatchedFolder {
  readonly workspace: string
  readonly folder: string
  readonly awake: boolean
  /** Held there, the most recently updated first. */
  readonly sessions: ReadonlyArray<string>
  readonly updatedAt: number
}

export interface Watched {
  /** By workspace, in the order they came. */
  readonly folders: ReadonlyMap<string, ReadonlyArray<WatchedFolder>>
  readonly leftOut: ReadonlyArray<{ readonly workspace: string; readonly count: number }>
}

/** The folders of `sessions`, those of `watchedWorkspaces` alone. */
export const watchedOf = (
  sessions: ReadonlyArray<WatchedSession>,
  watchedWorkspaces: ReadonlySet<string>,
  atMost: number = RADAR_LIMITS.folders,
): Watched => {
  const byFolder = new Map<string, Array<WatchedSession>>()
  for (const session of sessions) {
    if (!watchedWorkspaces.has(session.workspace)) continue
    const key = `${session.workspace}\0${session.folder}`
    const known = byFolder.get(key) ?? []
    known.push(session)
    byFolder.set(key, known)
  }
  const byWorkspace = new Map<string, Array<WatchedFolder>>()
  for (const held of byFolder.values()) {
    const first = held[0]
    if (first === undefined) continue
    const ordered = held.toSorted((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    const folder: WatchedFolder = {
      workspace: first.workspace,
      folder: first.folder,
      awake: held.some((session) => session.awake),
      sessions: ordered.map((session) => session.id),
      updatedAt: Math.max(...held.map((session) => session.updatedAt)),
    }
    const list = byWorkspace.get(first.workspace) ?? []
    list.push(folder)
    byWorkspace.set(first.workspace, list)
  }
  const folders = new Map<string, ReadonlyArray<WatchedFolder>>()
  const leftOut: Array<{ workspace: string; count: number }> = []
  for (const [workspace, list] of byWorkspace) {
    const ordered = list.toSorted(
      (a, b) =>
        Number(b.awake) - Number(a.awake) ||
        b.updatedAt - a.updatedAt ||
        a.folder.localeCompare(b.folder),
    )
    folders.set(workspace, ordered.slice(0, atMost))
    if (ordered.length > atMost) leftOut.push({ workspace, count: ordered.length - atMost })
  }
  return { folders, leftOut }
}

/**
 * Whether git runs for a workspace at all: two folders at least, and one awake or a pair already
 * known. Otherwise (the most common case) nothing runs.
 */
export const isActive = (folders: ReadonlyArray<WatchedFolder>, anyKnown: boolean): boolean =>
  folders.length >= 2 && (anyKnown || folders.some((folder) => folder.awake))

/** Whether a pair is compared: one side awake, or the pair known. */
export const isCompared = (
  a: { readonly awake: boolean },
  b: { readonly awake: boolean },
  known: boolean,
): boolean => known || a.awake || b.awake
