import { Schema } from "effect"
import { remotePathOf, type Workspace } from "./Workspace.ts"

/**
 * A workspace as a file of the project names it, for another machine to find its own: its remote
 * (`host/path`, lower-case host), else its name. Never its id, which each machine makes.
 */
export const WorkspaceHint = Schema.Struct({
  repo: Schema.NullOr(Schema.String),
  name: Schema.String,
})
export type WorkspaceHint = typeof WorkspaceHint.Type

/** The repository of a remote as a hint says it: `host/path`, the host in lower case. */
const repoOf = (remote: string | null): string | null => {
  if (remote === null) return null
  const read = remotePathOf(remote)
  return read === null ? null : `${read.host}/${read.path}`
}

/** How another machine finds `workspace`: by its remote, else by its name. */
export const hintOfWorkspace = (workspace: Pick<Workspace, "remote" | "name">): WorkspaceHint => ({
  repo: repoOf(workspace.remote),
  name: workspace.name,
})

/** The one of `candidates`, or `null` when there is none or more than one. */
const onlyOne = <W>(candidates: ReadonlyArray<W>): W | null =>
  candidates.length === 1 ? (candidates[0] ?? null) : null

/** Same repo, then same name among several clones; no repo: same name. `null`: none, or no way to choose. */
export const workspaceOfHint = (
  hint: WorkspaceHint,
  all: ReadonlyArray<Workspace>,
): Workspace | null => {
  if (hint.repo === null) return onlyOne(all.filter((one) => one.name === hint.name))
  const clones = all.filter((one) => repoOf(one.remote) === hint.repo)
  if (clones.length <= 1) return onlyOne(clones)
  return onlyOne(clones.filter((one) => one.name === hint.name))
}

/** Whether two hints name the same workspace, read without the workspaces of this machine. */
export const sameHint = (a: WorkspaceHint, b: WorkspaceHint): boolean =>
  a.repo === null && b.repo === null ? a.name === b.name : a.repo === b.repo

/** What says where an action works: only in these workspaces; absent or empty, in every one. */
export interface Restricted {
  readonly workspaces?: ReadonlyArray<WorkspaceHint> | undefined
}

/** `action` restricted to `workspaces`; none: it works in every one, and says nothing of it. */
export const restrictedTo = <A extends Restricted>(
  action: A,
  workspaces: ReadonlyArray<WorkspaceHint>,
): A => {
  const { workspaces: _workspaces, ...rest } = action
  return (workspaces.length === 0 ? rest : { ...rest, workspaces }) as A
}

/** Whether `action` works in some workspaces only. */
export const isRestricted = ({ workspaces }: Restricted): boolean =>
  workspaces !== undefined && workspaces.length > 0

/** The workspaces of `all` where `action` works: every one, unless it is restricted. */
export const workspacesFor = (
  action: Restricted,
  all: ReadonlyArray<Workspace>,
): ReadonlyArray<Workspace> => {
  if (!isRestricted(action)) return all
  const ids = new Set((action.workspaces ?? []).map((hint) => workspaceOfHint(hint, all)?.id))
  return all.filter((one) => ids.has(one.id))
}

/** Whether `action` works in the workspace `id` (`null`: in none, which a restricted one never does). */
export const worksIn = (
  action: Restricted,
  id: string | null,
  all: ReadonlyArray<Workspace>,
): boolean => !isRestricted(action) || workspacesFor(action, all).some((one) => one.id === id)
