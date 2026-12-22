import { describe, expect, it } from "@effect/vitest"
import { DEFAULT_WORKTREE_RECIPE } from "./Recipe.ts"
import { DEFAULT_RADAR_POLICY, DEFAULT_WORKTREE_POLICY, type Workspace } from "./Workspace.ts"
import { hintOfWorkspace, worksIn, workspaceOfHint, workspacesFor } from "./WorkspaceHint.ts"

/** A workspace named `name`, cloned from `remote`. */
const workspaceOf = (id: string, name: string, remote: string | null): Workspace => ({
  id,
  name,
  path: `/work/${id}`,
  kind: remote === null ? "folder" : "git",
  remote,
  defaultBranch: remote === null ? null : "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

describe("workspaceOfHint", () => {
  const api = workspaceOf("api", "api", "git@GitLab.example.com:team/api.git")
  const apiReview = workspaceOf("api-review", "api-review", "https://gitlab.example.com/team/api")
  const web = workspaceOf("web", "web", "git@gitlab.example.com:team/web.git")
  const notes = workspaceOf("notes", "notes", null)

  it("hints a folder by its remote, the host in lower case, else by its name", () => {
    expect(hintOfWorkspace(api)).toEqual({ repo: "gitlab.example.com/team/api", name: "api" })
    expect(hintOfWorkspace(notes)).toEqual({ repo: null, name: "notes" })
  })

  it("finds the one clone of the repository, whatever its name here", () => {
    const hint = { repo: "gitlab.example.com/team/api", name: "backend" }
    expect(workspaceOfHint(hint, [api, web, notes])?.id).toBe("api")
  })

  it("picks among two clones by name, and gives up when the name does not choose", () => {
    expect(workspaceOfHint(hintOfWorkspace(apiReview), [api, apiReview, web])?.id).toBe(
      "api-review",
    )
    expect(
      workspaceOfHint({ repo: "gitlab.example.com/team/api", name: "backend" }, [api, apiReview]),
    ).toBeNull()
  })

  it("finds none when no folder here is the repository", () => {
    expect(
      workspaceOfHint({ repo: "gitlab.example.com/team/billing", name: "api" }, [api, web]),
    ).toBeNull()
  })

  it("finds a folder with no remote by its name", () => {
    expect(workspaceOfHint(hintOfWorkspace(notes), [api, notes])?.id).toBe("notes")
    expect(workspaceOfHint({ repo: null, name: "drafts" }, [api, notes])).toBeNull()
  })
})

describe("an action restricted to some workspaces", () => {
  const api = workspaceOf("api", "api", "git@git.example.com:team/api.git")
  const web = workspaceOf("web", "web", null)
  const all = [api, web]
  const onlyApi = { workspaces: [hintOfWorkspace(api)] }

  it("works everywhere when it names none", () => {
    expect(workspacesFor({}, all)).toEqual(all)
    expect(workspacesFor({ workspaces: [] }, all)).toEqual(all)
    expect(worksIn({}, null, all)).toBe(true)
  })

  it("works in those it names only, never in none", () => {
    expect(workspacesFor(onlyApi, all)).toEqual([api])
    expect(worksIn(onlyApi, "api", all)).toBe(true)
    expect(worksIn(onlyApi, "web", all)).toBe(false)
    expect(worksIn(onlyApi, null, all)).toBe(false)
  })

  it("works nowhere here when this machine has none of them", () => {
    const gone = { workspaces: [{ repo: "git.example.com/team/old", name: "old" }] }
    expect(workspacesFor(gone, all)).toEqual([])
  })
})
