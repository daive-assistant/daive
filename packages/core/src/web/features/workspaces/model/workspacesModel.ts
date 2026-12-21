import {
  branchFor,
  type FolderListing,
  type GitFile,
  isPaused,
  isUnderWay,
  remotePathOf,
  type Session,
  type Text,
  type Workspace,
  type Worktree,
  type WorktreePolicy,
  worktreePathFor,
} from "@daive/sdk/contracts"

/** The sample name of the policy preview: a ticket key, as a launch would get. */
export const SAMPLE_NAME = "ABC-12"

/** How many sessions a workspace page shows at first, and adds on "Show more". */
export const SESSIONS_PAGE = 10

/**
 * `git.example.com/team/api` from the URL of a remote; a remote on this machine (a bare repository's
 * folder) by its last two folders, `team/api`.
 */
export const remoteLabelOf = (remote: string | null): string | null => {
  if (remote === null) return null
  const parsed = remotePathOf(remote)
  if (parsed !== null) return `${parsed.host}/${parsed.path}`
  const parts = remote
    .replace(/^file:\/\//, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .split("/")
    .filter((part) => part !== "")
  return parts.length === 0 ? remote : parts.slice(-2).join("/")
}

/** What a workspace's sessions are doing now, for its row and the sidebar. */
export interface SessionCounts {
  readonly total: number
  readonly working: number
  readonly waiting: number
}

export const sessionCountsOf = (
  sessions: ReadonlyArray<Session>,
  workspace: string,
): SessionCounts => {
  let total = 0
  let working = 0
  let waiting = 0
  for (const session of sessions) {
    if (session.workspace !== workspace) continue
    total++
    // A turn that waits for Claude's usage limit is under way, but does not work.
    if (session.status === "running" && !isPaused(session)) working++
    if (session.status === "waiting") waiting++
  }
  return { total, working, waiting }
}

/** How many workspaces the sidebar lists before "All workspaces". */
export const SIDEBAR_WORKSPACES = 8

/** A workspace as the sidebar lists it, with what its sessions do now. */
export interface SidebarWorkspace {
  readonly workspace: Workspace
  readonly counts: SessionCounts
}

/**
 * The workspaces under Workspaces in the sidebar: by most recent activity (the latest session
 * there, else when it was added), at most `SIDEBAR_WORKSPACES`; `more` says whether others are
 * left out.
 */
export const sidebarWorkspacesOf = (
  workspaces: ReadonlyArray<Workspace>,
  sessions: ReadonlyArray<Session>,
): { readonly shown: ReadonlyArray<SidebarWorkspace>; readonly more: boolean } => {
  const latest = new Map<string, number>()
  for (const session of sessions) {
    if (session.workspace === null) continue
    latest.set(session.workspace, Math.max(latest.get(session.workspace) ?? 0, session.updatedAt))
  }
  const activityOf = (workspace: Workspace) =>
    Math.max(latest.get(workspace.id) ?? 0, workspace.addedAt)
  const ranked = workspaces.toSorted(
    (a, b) => activityOf(b) - activityOf(a) || a.name.localeCompare(b.name),
  )
  return {
    shown: ranked.slice(0, SIDEBAR_WORKSPACES).map((workspace) => ({
      workspace,
      counts: sessionCountsOf(sessions, workspace.id),
    })),
    more: ranked.length > SIDEBAR_WORKSPACES,
  }
}

/** Case and accents ignored: "Ete" finds "Été". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** One page of the sessions in `folder`s, the latest first, searched by title. */
export interface SessionsPage {
  readonly shown: ReadonlyArray<Session>
  /** All that match the search. */
  readonly matching: number
  /** All the sessions there, search or not. */
  readonly total: number
}

export const sessionsPageOf = (
  sessions: ReadonlyArray<Session>,
  where: (session: Session) => boolean,
  query: string,
  limit: number,
): SessionsPage => {
  const here = sessions.filter(where).toSorted((a, b) => b.updatedAt - a.updatedAt)
  const needle = fold(query.trim())
  const matching =
    needle === "" ? here : here.filter((session) => fold(session.title).includes(needle))
  return { shown: matching.slice(0, limit), matching: matching.length, total: here.length }
}

/** The sessions of a workspace: by its id. */
export const inWorkspace = (workspace: string) => (session: Session) =>
  session.workspace === workspace

/** The sessions working in a folder (a worktree): by their folder. */
export const inFolder = (folder: string) => (session: Session) =>
  session.cwd === folder || session.cwd.startsWith(`${folder}/`)

/** A folder of the Add workspace browser, before its words are put on it. */
export interface FolderChoice {
  readonly name: string
  readonly path: string
  readonly isRepository: boolean
  /** The workspace already there, by its name. */
  readonly addedAs: string | null
}

const joinPath = (folder: string, name: string) =>
  folder.endsWith("/") ? `${folder}${name}` : `${folder}/${name}`

export const folderChoicesOf = (
  listing: FolderListing,
  workspaces: ReadonlyArray<Workspace>,
): ReadonlyArray<FolderChoice> => {
  const added = new Map(workspaces.map((workspace) => [workspace.path, workspace.name]))
  return listing.folders.map((folder) => {
    const path = joinPath(listing.path, folder.name)
    return {
      name: folder.name,
      path,
      isRepository: folder.isRepository,
      addedAs: added.get(path) ?? null,
    }
  })
}

/** The last name of a path: what the Add dialog offers as the workspace's name. */
export const folderNameOf = (path: string): string => {
  const parts = path.replace(/\/+$/, "").split("/")
  return parts[parts.length - 1] ?? ""
}

/** The longest workspace id (`WorkspaceId`). */
const ID_AT_MOST = 40

/**
 * The id the server will give a workspace named `name` (the server's `slug.ts`), shown under
 * "Advanced" before it is added. The server decides; this only previews it.
 */
export const workspaceIdPreview = (name: string, taken: ReadonlySet<string>): string => {
  const slug =
    fold(name)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, ID_AT_MOST)
      .replace(/-+$/, "") || "workspace"
  if (!taken.has(slug)) return slug
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const id = `${slug.slice(0, ID_AT_MOST - suffix.length).replace(/-+$/, "")}${suffix}`
    if (!taken.has(id)) return id
  }
}

/** What the policy gives for the sample name: the branch and the folder of the worktree. */
export const policyPreviewOf = (
  workspace: Workspace,
  policy: WorktreePolicy,
): { readonly branch: string; readonly path: string } => ({
  branch: branchFor(policy, SAMPLE_NAME),
  path: worktreePathFor({ ...workspace, worktrees: policy }, SAMPLE_NAME),
})

/** The marks of a worktree row, most serious first. */
export type WorktreeMark = "gone" | "unreadable" | "locked"

export const worktreeMarksOf = (worktree: Worktree): ReadonlyArray<WorktreeMark> => [
  ...(worktree.prunable ? (["gone"] as const) : []),
  ...(!worktree.prunable && worktree.dirty === null ? (["unreadable"] as const) : []),
  ...(worktree.locked === null ? [] : (["locked"] as const)),
]

/** Why "Delete this worktree" cannot be chosen, or `null` when it may be asked. */
export type RemovalBlock = "notOwned" | "locked" | null

export const removalBlockOf = (worktree: Worktree): RemovalBlock =>
  !worktree.owned ? "notOwned" : worktree.locked !== null ? "locked" : null

/** Whether a session works in the folder `path` now: under way or open (as the server tells). */
export const isWorkedIn = (sessions: ReadonlyArray<Session>, path: string): boolean =>
  sessions.some(
    (session) =>
      (session.cwd === path || session.worktree?.path === path) &&
      (isUnderWay(session.status) || session.live),
  )

/**
 * Why "Delete this worktree" of a workspace's Worktrees panel cannot be chosen, where the removal
 * may be forced: only a folder already gone (pruned instead) or a session at work.
 */
export type ForcedRemovalBlock = "gone" | "busy" | null

export const forcedRemovalBlockOf = (
  worktree: Worktree,
  sessions: ReadonlyArray<Session>,
): ForcedRemovalBlock =>
  worktree.prunable ? "gone" : isWorkedIn(sessions, worktree.path) ? "busy" : null

/**
 * The state a worktree's line tells of its preparation; `null`: Daive did not prepare it (not its
 * own, or made before it prepared any).
 * - `preparing`, with the run whose log says where it is;
 * - `ready`, with the time it took, how many paths were left out, and its setup when it failed
 *   (its exit code, or why it has none), with the run whose log holds what it printed;
 * - `interrupted`: Daive stopped while preparing it; the next launch there finishes it.
 */
export type PreparedState =
  | { readonly _tag: "preparing"; readonly run: string | null }
  | {
      readonly _tag: "ready"
      readonly ms: number
      readonly leftOut: number
      readonly heldBack: boolean
      readonly setupFailed: {
        readonly exitCode: number | null
        readonly why: Text | null
        readonly run: string | null
      } | null
    }
  | { readonly _tag: "interrupted" }

export const preparedStateOf = (prepared: Worktree["prepared"]): PreparedState | null => {
  if (prepared === null) return null
  switch (prepared.state) {
    case "preparing":
      return { _tag: "preparing", run: prepared.run }
    case "interrupted":
      return { _tag: "interrupted" }
    case "ready":
      return {
        _tag: "ready",
        ms: Math.max(0, (prepared.endedAt ?? prepared.startedAt) - prepared.startedAt),
        leftOut: prepared.skipped.length,
        heldBack: prepared.heldBack,
        setupFailed:
          prepared.setup?.state === "failed"
            ? { exitCode: prepared.setup.exitCode, why: prepared.setup.why, run: prepared.run }
            : null,
      }
  }
}

/** How many worktrees `git worktree prune` would forget: those whose folder is gone. */
export const prunableCountOf = (worktrees: ReadonlyArray<Worktree>): number =>
  worktrees.filter((worktree) => worktree.prunable).length

/** What names a worktree: its branch, or its folder when detached. */
export const worktreeLabelOf = (worktree: {
  readonly path: string
  readonly branch: string | null
}): string => worktree.branch ?? worktree.path.split("/").filter(Boolean).pop() ?? worktree.path

/** The worktree of `workspace`'s list on `branch`. */
export const worktreeOn = (
  worktrees: ReadonlyArray<Worktree>,
  branch: string,
): Worktree | undefined => worktrees.find((worktree) => worktree.branch === branch)

/** The worktree a session works in, when Daive created it (the close-session choice). */
export const ownedWorktreeOf = (
  worktrees: ReadonlyArray<Worktree>,
  cwd: string,
): Worktree | undefined =>
  worktrees.find(
    (worktree) =>
      worktree.owned &&
      worktree.branch !== null &&
      !worktree.prunable &&
      (cwd === worktree.path || cwd.startsWith(`${worktree.path}/`)),
  )

/** The page of the worktree on `branch` (the route takes the branch, slashes and all). */
export const worktreeRouteOf = (workspace: string, branch: string): string =>
  `/workspaces/${encodeURIComponent(workspace)}/worktrees/${branch
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`

/** The branch of a worktree route's rest (`*`), decoded. */
export const branchOfRoute = (rest: string): string =>
  rest
    .split("/")
    .filter((part) => part !== "")
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })
    .join("/")

/** A porcelain `XY` code as it shows on a file: `M`, `A`, `D`, `R`, `??`, `UU`. */
export const codeLabelOf = (file: GitFile): string => {
  if (file.code === "??" || file.code === "!!") return file.code
  const [x = " ", y = " "] = file.code
  if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) return "UU"
  const shown = x === " " ? y : x
  return shown.trim() === "" ? file.code.trim() : shown
}

/** The tone of a file's code: new, removed, in conflict, changed (amber: to mind, not waiting). */
export const codeToneOf = (file: GitFile): "success" | "danger" | "warning" | "neutral" => {
  const label = codeLabelOf(file)
  if (label === "UU") return "danger"
  if (label === "A" || label === "??") return "success"
  if (label === "D") return "danger"
  return label === "M" || label === "R" ? "warning" : "neutral"
}

/** What happened to a changed file, in a word rather than git's code. */
export type ChangeWord =
  | "added"
  | "untracked"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "conflict"
  | "changed"

export const codeWordOf = (file: GitFile): ChangeWord => {
  switch (codeLabelOf(file)) {
    case "A":
      return "added"
    case "??":
      return "untracked"
    case "M":
      return "modified"
    case "D":
      return "deleted"
    case "R":
      return "renamed"
    case "C":
      return "copied"
    case "UU":
      return "conflict"
    default:
      return "changed"
  }
}

/** At most this many changed files are listed in the Git panel. */
export const STATUS_FILES_SHOWN = 200

/**
 * The workspace a page is about (`/workspaces/api`, its worktrees and settings), for "New session"
 * to preselect it; `null` elsewhere.
 */
export const workspaceOfPath = (path: string): string | null => {
  const route = path.split("?")[0] ?? path
  const match = /^\/(?:settings\/)?workspaces\/([^/]+)/.exec(route)
  if (match?.[1] === undefined) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

/** How many sessions a workspace shows on the workspaces page. */
export const LATEST_SESSIONS = 5

/** Whether a session asks for me (a request) or works now: those come first. */
const urgencyOf = (session: Session): number =>
  session.pending.length > 0 || session.status === "waiting"
    ? 0
    : session.status === "running" && !isPaused(session)
      ? 1
      : 2

/**
 * The few sessions a workspace shows on the workspaces page: those waiting for me, then those
 * running, then the latest; and how many it has in all.
 */
export const latestSessionsOf = (
  sessions: ReadonlyArray<Session>,
  where: (session: Session) => boolean,
  count = LATEST_SESSIONS,
): { readonly shown: ReadonlyArray<Session>; readonly total: number } => {
  const here = sessions.filter(where)
  return {
    shown: here
      .toSorted((a, b) => urgencyOf(a) - urgencyOf(b) || b.updatedAt - a.updatedAt)
      .slice(0, count),
    total: here.length,
  }
}

/** Where a session works, under the workspace's folder: `.claude/worktrees/x`, or `null` there. */
export const whereInOf = (cwd: string, base: string): string | null =>
  cwd === base ? null : cwd.startsWith(`${base}/`) ? cwd.slice(base.length + 1) : cwd

/** A copy of a repository and the files changed in it, for the conflict radar. */
export interface Lot {
  readonly label: string
  readonly files: ReadonlyArray<string>
}

/** What the conflict radar says: how many copies it compared, and each file changed in two. */
export interface Radar {
  readonly compared: number
  readonly shared: ReadonlyArray<{ readonly path: string; readonly lots: ReadonlyArray<string> }>
}

/**
 * The conflict radar: the files changed in more than one copy of a repository (its folder and its
 * worktrees), which would conflict once merged; by path.
 */
export const radarOf = (lots: ReadonlyArray<Lot>): Radar => {
  const by = new Map<string, Array<string>>()
  for (const lot of lots) {
    for (const path of new Set(lot.files)) by.set(path, [...(by.get(path) ?? []), lot.label])
  }
  return {
    compared: lots.length,
    shared: [...by.entries()]
      .filter(([, labels]) => labels.length > 1)
      .map(([path, labels]) => ({ path, lots: labels }))
      .toSorted((a, b) => a.path.localeCompare(b.path)),
  }
}

/** A worktree's folder as the workspace sees it: `.claude/worktrees/abc-12`, or its full path. */
export const worktreePlaceOf = (workspacePath: string, worktreePath: string): string =>
  worktreePath.startsWith(`${workspacePath}/`)
    ? worktreePath.slice(workspacePath.length + 1)
    : worktreePath
