import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { Prepared, WorktreeRecipe } from "./Recipe.ts"

/** Immutable slug, e.g. `api`: chosen at add time from the folder name, never changed. */
export const WorkspaceId = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/))
export type WorkspaceId = typeof WorkspaceId.Type

/**
 * Where Daive creates the worktrees of a workspace, and how it names their branches.
 * - `root`: a folder relative to the workspace's own (default `.claude/worktrees`), or absolute.
 * - `branch`: a template over `name`: `{name}` (default), `{name|lower}`, `{name|slug}`,
 *   e.g. `feat/{name}`. Each placeholder gives the name as a branch takes it (`branchSlugOf`):
 *   "Fix the café / VAT" → `fix-the-cafe-vat`.
 */
export const WorktreePolicy = Schema.Struct({ root: Schema.String, branch: Schema.String })
export type WorktreePolicy = typeof WorktreePolicy.Type
export const DEFAULT_WORKTREE_POLICY: WorktreePolicy = {
  root: ".claude/worktrees",
  branch: "{name}",
}

/**
 * How the collision radar watches a workspace, per machine: `watch` off and it reads nothing of it;
 * `ignore`, globs from the repository's top, adds to the radar's own defaults
 * (`DEFAULT_RADAR_IGNORE`), and `!pattern` gives a default back.
 */
export const RadarPolicy = Schema.Struct({
  watch: Schema.Boolean,
  ignore: Schema.Array(Schema.String),
})
export type RadarPolicy = typeof RadarPolicy.Type
export const DEFAULT_RADAR_POLICY: RadarPolicy = { watch: true, ignore: [] }

/**
 * A folder the person works in: a target (kind `workspace`, id = `id`) and a space (its sessions,
 * runs, worktrees, git state and related targets). Over the wire, with what git says now.
 */
export const Workspace = Schema.Struct({
  id: WorkspaceId,
  name: Schema.String,
  /** Realpath at add time; compared by realpath. */
  path: Schema.String,
  /** `folder`: no git; sessions work, git panel and worktrees do not. */
  kind: Schema.Literals(["git", "folder"]),
  /** URL of `origin`, read from git, never typed. */
  remote: Schema.NullOr(Schema.String),
  /** Local branch of `origin/HEAD`, else the main checkout's branch. Never fetched. */
  defaultBranch: Schema.NullOr(Schema.String),
  /** The folder is there (and still a repository for `git`). */
  available: Schema.Boolean,
  worktrees: WorktreePolicy,
  /** What a new worktree gets: where I disagree with the defaults, its ports, its setup. */
  recipe: WorktreeRecipe,
  /** What the collision radar watches of it, and what it leaves out. */
  radar: RadarPolicy,
  addedAt: Schema.Number,
})
export type Workspace = typeof Workspace.Type

/** A worktree of a workspace, as `git worktree list` and Daive's own records say. */
export const Worktree = Schema.Struct({
  workspace: WorkspaceId,
  path: Schema.String,
  /** `null`: detached HEAD (not a target). */
  branch: Schema.NullOr(Schema.String),
  /** Daive created it: only those are ever offered for removal. */
  owned: Schema.Boolean,
  /** Lock reason, when locked. */
  locked: Schema.NullOr(Schema.String),
  /** Its folder is gone. */
  prunable: Schema.Boolean,
  /** Versus the default branch; `null` when git could not tell. */
  ahead: Schema.NullOr(Schema.Number),
  behind: Schema.NullOr(Schema.Number),
  /** Changed files; `null` when its status could not be read ("unreadable"). */
  dirty: Schema.NullOr(Schema.Number),
  /** What Daive did to it when it made it; `null`: not Daive's, or made before Daive prepared any. */
  prepared: Schema.NullOr(Prepared),
  /** Of its ports (`prepared.ports`), those something answers on now. */
  answering: Schema.Array(Schema.Int),
})
export type Worktree = typeof Worktree.Type

/** A changed file of a checkout: its path and its porcelain `XY` code. */
export const GitFile = Schema.Struct({ path: Schema.String, code: Schema.String })
export type GitFile = typeof GitFile.Type

export const GitStatus = Schema.Struct({
  branch: Schema.NullOr(Schema.String),
  upstream: Schema.NullOr(Schema.String),
  ahead: Schema.Number,
  behind: Schema.Number,
  files: Schema.Array(GitFile),
  truncated: Schema.Boolean,
})
export type GitStatus = typeof GitStatus.Type

/** The git side of a workspace: its main checkout and its other worktrees. */
export const WorkspaceGit = Schema.Struct({
  workspace: WorkspaceId,
  status: Schema.NullOr(GitStatus),
  worktrees: Schema.Array(Worktree),
  readAt: Schema.Number,
  failure: Schema.NullOr(Text),
})
export type WorkspaceGit = typeof WorkspaceGit.Type

/** A folder's sub-folders, for the "Add a workspace" browser. */
export const FolderListing = Schema.Struct({
  path: Schema.String,
  parent: Schema.NullOr(Schema.String),
  isRepository: Schema.Boolean,
  folders: Schema.Array(Schema.Struct({ name: Schema.String, isRepository: Schema.Boolean })),
})
export type FolderListing = typeof FolderListing.Type

/**
 * The session's Changes tab: the changed files of a checkout and their diffs. Bounded: a
 * patch too large is `null` with `truncated`, and so is a list too long.
 */
export const CheckoutDiff = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      /** The porcelain `XY` code. */
      status: Schema.String,
      additions: Schema.Number,
      deletions: Schema.Number,
      patch: Schema.NullOr(Schema.String),
      truncated: Schema.Boolean,
    }),
  ),
  truncated: Schema.Boolean,
})
export type CheckoutDiff = typeof CheckoutDiff.Type

const SCP_LIKE = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(.+)$/
const URL_LIKE = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?\/(.+)$/

/** `git@host:group/project.git`, `https://host/group/project(.git)`, `ssh://…` → `{ host, path }` (path without `.git`). */
export const remotePathOf = (
  remote: string,
): { readonly host: string; readonly path: string } | null => {
  const text = remote.trim()
  const match = URL_LIKE.exec(text) ?? (text.includes("://") ? null : SCP_LIKE.exec(text))
  if (match === null) return null
  const [, host = "", rest = ""] = match
  const path = rest
    .replace(/[?#].*$/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
  return host === "" || path === "" ? null : { host: host.toLowerCase(), path }
}

/** A repository of a forge: the host it is cloned from, and its path there (`acme/api`). */
export interface RemoteRepository {
  readonly host: string
  readonly path: string
}

/** The host a forge also answers SSH on, over 443: `ssh.github.com`, `altssh.gitlab.com`. */
const SSH_HOST = /^(?:alt)?ssh\./

/**
 * Whether `remote` is a clone of `repository`: its host (or its SSH one, `ssh.<host>`) and its path,
 * whatever their case. A remote
 * on disk (`/srv/git/acme/api.git`, `file://…`, as a sandbox's) names no host: the end of its path
 * alone is judged.
 */
export const isRemoteOf = (remote: string, repository: RemoteRepository): boolean => {
  const wanted = repository.path.toLowerCase()
  const read = remotePathOf(remote)
  if (read !== null) {
    const host = repository.host.toLowerCase()
    return (
      (read.host === host || read.host.replace(SSH_HOST, "") === host) &&
      read.path.toLowerCase() === wanted
    )
  }
  const local = remote
    .trim()
    .replace(/^file:\/\//, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .toLowerCase()
  return local.startsWith("/") && local.endsWith(`/${wanted}`)
}

/** The workspaces that are clones of `repository`: two forges with the same path are told apart. */
export const workspacesOfRemote = <W extends Pick<Workspace, "remote">>(
  workspaces: ReadonlyArray<W>,
  repository: RemoteRepository,
): ReadonlyArray<W> =>
  workspaces.filter((one) => one.remote !== null && isRemoteOf(one.remote, repository))

/** Accents off: `é` → `e`. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "")

/** The longest name a branch slug keeps: as long as a worktree's folder. */
export const BRANCH_SLUG_AT_MOST = 64

/**
 * A name as a git branch takes it: accents off, lower case, each run of anything but `a-z0-9` one
 * `-`, none at either end, at most `BRANCH_SLUG_AT_MOST` characters. "Quick fix of the café's
 * rounding / VAT !" → `quick-fix-of-the-cafe-s-rounding-vat`; `""` when nothing is left (`!!!`).
 */
export const branchSlugOf = (name: string): string =>
  plain(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, BRANCH_SLUG_AT_MOST)
    .replace(/-+$/, "")

/**
 * The branch of a new worktree named `name`, by the workspace's template: every placeholder
 * (`{name}`, `{name|lower}`, `{name|slug}`) gives `branchSlugOf(name)`, so that a session named in
 * words never makes a branch git refuses (spaces, `'`, `!`).
 */
export const branchFor = (policy: WorktreePolicy, name: string): string => {
  const slug = branchSlugOf(name)
  return policy.branch
    .replaceAll("{name|lower}", slug)
    .replaceAll("{name|slug}", slug)
    .replaceAll("{name}", slug)
}

/** The folder of a worktree whose name gives nothing to keep. */
const FALLBACK_FOLDER = "worktree"

/** A folder name from a name or a branch: `feat/xyz-1` → `feat-xyz-1`; accents stripped, `[A-Za-z0-9._-]` kept, at most 64 characters. */
export const worktreeFolderOf = (name: string): string => {
  const folder = plain(name)
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    // A leading dot would hide the folder, or climb out of the root (`..`).
    .replace(/^[-.]+/, "")
    .slice(0, 64)
    .replace(/[-.]+$/, "")
  return folder === "" ? FALLBACK_FOLDER : folder
}

/** `a` and `b` joined with one `/`, the way a POSIX path joins. */
const joinPath = (a: string, b: string) => `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}`

/** Where the worktree `name` of `workspace` goes: `<root>/<worktreeFolderOf(name)>`, root resolved against the workspace path. */
export const worktreePathFor = (
  workspace: Pick<Workspace, "path" | "worktrees">,
  name: string,
): string => {
  const root = workspace.worktrees.root.replace(/^\.\/+/, "")
  const base = root.startsWith("/") ? root : joinPath(workspace.path, root)
  return joinPath(base, worktreeFolderOf(name))
}
