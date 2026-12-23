import {
  remotePathOf,
  type TargetGroup,
  type Workspace,
  type WorkspaceChoice,
  workspacesOfRemote,
} from "@daive/sdk/contracts"
import { GitHubMessages } from "../../messages.ts"

/**
 * Where to work on what is in `repository`, whose page is at `url`: the one available workspace
 * whose remote is that repository on that server (the same path on another forge is not it); a
 * choice when there are several; nowhere, with the reason, when none is.
 */
export const workspaceFor = (
  { repository, url }: { readonly repository: string; readonly url: string },
  workspaces: ReadonlyArray<Workspace>,
): WorkspaceChoice => {
  const matching = workspacesOfRemote(workspaces, { host: new URL(url).hostname, path: repository })
  if (matching.length === 0) {
    return { _tag: "Nowhere", reason: GitHubMessages.text("workspace.none", { repository }) }
  }
  const available = matching.filter((workspace) => workspace.available)
  const [only] = available
  if (available.length === 1 && only !== undefined) return { _tag: "Found", workspace: only.id }
  return { _tag: "Pick", options: matching.map((workspace) => workspace.id), linked: [] }
}

/**
 * The repositories a space may follow: those of what was read (`rows` of kind `repository`), and
 * those my workspaces are clones of on the server `url`. Each once, by name.
 */
export const repositoryGroupsOf = (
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
