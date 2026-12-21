import {
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type FilterNode,
  parseFilter,
  type RunSummary,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  branchNames,
  ISSUE_FILTER,
  type Issue,
  issueMatches,
  repositoryOf,
  shownRepository,
  startMoveOf,
  type Team,
} from "../../shared/index.ts"
import {
  type FolderRule,
  folderOf,
  lastRunBranch,
  orderRules,
  ruleIdOf,
  scopeOf,
} from "./folder.ts"

const filterOf = (text: string): FilterNode => {
  const parsed = parseFilter(ISSUE_FILTER, text)
  if (parsed._tag !== "Ok") throw new Error(text)
  return parsed.filter
}

const ruleOf = (id: string, text: string, repository: string): FolderRule => ({
  id,
  text,
  filter: filterOf(text),
  repository,
})

const workspaceOf = (id: string, remote: string | null, available = true): Workspace => ({
  id,
  name: id,
  path: `/work/${id}`,
  kind: "git",
  remote,
  defaultBranch: "main",
  available,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

/** `ENG-41` of the project Exports, mine, which `ENG-40` blocks. */
const anIssue = (change: Partial<Issue> = {}): Issue => ({
  id: "issue-eng-41",
  key: "ENG-41",
  title: "Import a folder",
  url: "https://linear.app/acme/issue/ENG-41",
  description: "Every file of a folder.",
  team: { id: "team-eng", key: "ENG" },
  state: { id: "todo", name: "Todo", type: "unstarted" },
  priority: 3,
  assignee: { id: "user-ada", name: "Ada Lovelace", handle: "ada" },
  mine: true,
  labels: [],
  cycle: null,
  project: { id: "project-exports", name: "Exports" },
  parent: null,
  estimate: null,
  dueDate: null,
  branchName: "ada/eng-41-import-a-folder",
  attachments: [],
  blockers: [{ id: "issue-eng-40", key: "ENG-40", stateType: "unstarted" }],
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:00.000Z",
  closedAt: null,
  ...change,
})

const passesFor = (issue: Issue) => (filter: FilterNode) =>
  issueMatches(filter, issue, { linearViews: [], today: "2026-12-21" }, "ada")

const WEB = workspaceOf("web", "git@git.example.com:acme/web.git")
const API = workspaceOf("api", "https://git.example.com/acme/api")
const TEAM_RULE = ruleOf("team-eng", "team:ENG", "git.example.com/acme/web")

describe("the folder rules", () => {
  it("tells a project's rule, a team's, and the others", () => {
    expect(scopeOf(filterOf('project:"Exports"'))).toBe("project")
    expect(scopeOf(filterOf("team:ENG"))).toBe("team")
    expect(scopeOf(filterOf("team:ENG AND label:bug"))).toBe("other")
    expect(scopeOf(filterOf("NOT team:ENG"))).toBe("other")
  })

  it("tries projects', then teams', then the others, each by file name", () => {
    const ordered = orderRules([
      ruleOf("b-other", "label:bug", "x/y"),
      ruleOf("z-team", "team:ENG", "x/y"),
      ruleOf("a-team", "team:WEB", "x/y"),
      ruleOf("q-project", 'project:"Exports"', "x/y"),
    ])
    expect(ordered.map((one) => one.id)).toEqual(["q-project", "a-team", "z-team", "b-other"])
  })

  it("names a rule's file by its filter", () => {
    expect(ruleIdOf("team:ENG")).toBe("team-eng")
    expect(ruleIdOf('project:"Café exports"')).toBe("project-cafe-exports")
    expect(ruleIdOf("!!!")).toBe("rule")
  })
})

describe("folderOf", () => {
  it("gives the folder of a true rule when the issue is mine", () => {
    const found = folderOf(anIssue(), [API, WEB], [TEAM_RULE], passesFor(anIssue()))
    expect(found.choice).toEqual({ _tag: "Found", workspace: "web" })
    expect(found.rule?.id).toBe("team-eng")
  })

  it("puts it first in a choice when the issue is not mine", () => {
    const issue = anIssue({ mine: false, assignee: null })
    const found = folderOf(issue, [API, WEB], [TEAM_RULE], passesFor(issue))
    expect(found.choice).toEqual({ _tag: "Pick", options: ["api", "web"], linked: ["web"] })
  })

  it("says why nowhere when the rule's repository is not open here", () => {
    const rule = ruleOf("team-eng", "team:ENG", "git.example.com/acme/mobile")
    const found = folderOf(anIssue(), [API, WEB], [rule], passesFor(anIssue()))
    expect(found.choice._tag).toBe("Nowhere")
    if (found.choice._tag === "Nowhere") {
      expect(found.choice.reason).toEqual({
        key: "linear.folder.nowhere",
        params: { repository: "acme/mobile" },
      })
    }
  })

  it("takes the first true rule, a project's before a team's", () => {
    const project = ruleOf("exports", 'project:"Exports"', "git.example.com/acme/api")
    const found = folderOf(anIssue(), [API, WEB], [TEAM_RULE, project], passesFor(anIssue()))
    expect(found.choice).toEqual({ _tag: "Found", workspace: "api" })
  })

  it("without a true rule: the only folder there is, else a choice", () => {
    const issue = anIssue({ team: { id: "team-web", key: "WEB" } })
    expect(folderOf(issue, [WEB], [TEAM_RULE], passesFor(issue)).choice).toEqual({
      _tag: "Found",
      workspace: "web",
    })
    expect(
      folderOf(issue, [API, WEB, workspaceOf("old", null, false)], [], passesFor(issue)).choice,
    ).toEqual({ _tag: "Pick", options: ["api", "web"], linked: [] })
  })
})

describe("repositories and branches", () => {
  it("names a repository by host and path, a remote on disk by its last two segments", () => {
    expect(repositoryOf("git@git.example.com:acme/web.git")).toBe("git.example.com/acme/web")
    expect(repositoryOf("https://Git.Example.com/acme/web/")).toBe("git.example.com/acme/web")
    expect(repositoryOf("/srv/git/acme/web.git")).toBe("acme/web")
    expect(repositoryOf("file:///srv/git/acme/web.git")).toBe("acme/web")
    expect(repositoryOf(null)).toBeNull()
    expect(shownRepository("git.example.com/acme/web")).toBe("acme/web")
    expect(shownRepository("acme/web")).toBe("acme/web")
  })

  it("knows a branch that names an issue by its key, never a longer number", () => {
    expect(branchNames("eng-40-reject-empty-files", "ENG-40", null)).toBe(true)
    expect(branchNames("ada/eng-40-reject", "ENG-40", null)).toBe(true)
    expect(branchNames("feature/ENG-40", "ENG-40", null)).toBe(true)
    expect(branchNames("eng-400-other", "ENG-40", null)).toBe(false)
    expect(branchNames("beng-40", "ENG-40", null)).toBe(false)
    expect(branchNames("their-own", "ENG-40", "their-own")).toBe(true)
  })

  it("takes the branch of the last run that has one", () => {
    const run = (createdAt: number, checkout: RunSummary["placement"]["checkout"]) =>
      ({ createdAt, placement: { workspace: "web", checkout, path: "/x" } }) as RunSummary
    expect(
      lastRunBranch([
        run(1, { _tag: "Isolated", name: "a", branch: "old", base: null }),
        run(3, { _tag: "Main" }),
        run(2, { _tag: "Isolated", name: "b", branch: "new", base: null }),
      ]),
    ).toBe("new")
    expect(lastRunBranch([run(1, { _tag: "Main" })])).toBeNull()
  })
})

describe("the start move", () => {
  const team: Pick<Team, "states" | "startState"> = {
    states: [
      { id: "todo", name: "Todo", type: "unstarted" },
      { id: "doing", name: "Doing", type: "started" },
      { id: "progress", name: "In Progress", type: "started" },
    ],
    startState: "progress",
  }

  it("moves an issue not started to its team's start state, and me when nobody has it", () => {
    expect(startMoveOf(anIssue(), team)).toEqual({
      to: { id: "progress", name: "In Progress", type: "started" },
      assignMe: false,
    })
    expect(startMoveOf(anIssue({ assignee: null }), { ...team, startState: null })).toEqual({
      to: { id: "doing", name: "Doing", type: "started" },
      assignMe: true,
    })
    expect(
      startMoveOf(anIssue({ state: { id: "doing", name: "Doing", type: "started" } }), team),
    ).toBeNull()
    expect(startMoveOf(anIssue(), null)).toBeNull()
  })
})
