import {
  remotePathOf,
  type TargetGroup,
  type Workspace,
  type WorkspaceChoice,
} from "@daive/sdk/contracts"
import { GitLabMessages } from "../../messages.ts"
import { sameProject } from "../../shared/reference.ts"

/**
 * The project path a remote points at: `group/project` of `git@host:group/project.git` or of
 * `https://host/group/project`; for a remote on disk (`/srv/git/team/api.git`, `file://…`, as the
 * sandbox's), its last segments, matched from the end against the project.
 */
const remoteMatches = (remote: string, project: string): boolean => {
  const path = remotePathOf(remote)?.path
  if (path !== undefined) return sameProject(path, project)
  const local = remote
    .trim()
    .replace(/^file:\/\//, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
  if (!local.startsWith("/")) return false
  const segments = local.split("/")
  const wanted = project.split("/")
  return sameProject(segments.slice(-wanted.length).join("/"), project)
}

/**
 * Where to work on a merge request of `project`: the one available workspace whose remote is that
 * project; a choice when there are several; nowhere, with the reason, when none is.
 */
export const workspaceFor = (
  project: string,
  workspaces: ReadonlyArray<Workspace>,
): WorkspaceChoice => {
  const matching = workspaces.filter(
    (workspace) => workspace.remote !== null && remoteMatches(workspace.remote, project),
  )
  if (matching.length === 0) {
    return { _tag: "Nowhere", reason: GitLabMessages.text("workspace.none", { project }) }
  }
  const available = matching.filter((workspace) => workspace.available)
  const [only] = available
  if (available.length === 1 && only !== undefined) return { _tag: "Found", workspace: only.id }
  return { _tag: "Pick", options: matching.map((workspace) => workspace.id), linked: [] }
}

/**
 * The projects a space may follow: those of the merge requests read (`rows` of kind `project`), and
 * those my workspaces are clones of on the instance `url`. Each once, by path.
 */
export const projectGroupsOf = (
  rows: ReadonlyArray<{ readonly data: Readonly<Record<string, unknown>> }>,
  workspaces: ReadonlyArray<Pick<Workspace, "remote">>,
  url: string | null,
): ReadonlyArray<TargetGroup> => {
  const host = url === null ? null : new URL(url).hostname
  const paths = [
    ...rows.map((row) => row.data.path),
    ...workspaces.map(({ remote }) => {
      const at = remote === null ? null : remotePathOf(remote)
      return at === null || at.host !== host ? null : at.path
    }),
  ].filter((path) => typeof path === "string")
  const once = new Map<string, string>()
  for (const path of paths) if (!once.has(path.toLowerCase())) once.set(path.toLowerCase(), path)
  return [...once.values()].toSorted().map((path) => ({ id: path, label: path }))
}
