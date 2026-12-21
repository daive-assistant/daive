import {
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  parseFilter,
  type Workspace,
} from "@daive/sdk/contracts"
import type { Row } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Stream } from "effect"
import type { Folders } from "../src/server/application/folders.ts"
import type { Issues } from "../src/server/application/issues.ts"
import { issueKind } from "../src/server/application/kind.ts"
import type { Sync } from "../src/server/application/sync.ts"
import type { Following, Views } from "../src/server/application/views.ts"
import { type FolderRule, folderOf } from "../src/server/domain/folder.ts"
import { issueRowOf } from "../src/server/domain/issue.ts"
import { ISSUE_FILTER, issueMatches } from "../src/shared/filter.ts"
import { type Issue, PRIORITIES, type StateType } from "../src/shared/model.ts"

const TYPES: ReadonlyArray<StateType> = ["triage", "backlog", "unstarted", "started"]

/** The `n`th open issue of a copy of 5,000: every field filled, some blocked. */
const issueOf = (n: number): Issue => {
  const type = TYPES[n % TYPES.length] ?? "backlog"
  return {
    id: `issue-${n}`,
    key: `ENG-${n + 1}`,
    title: `Issue number ${n}`,
    url: `https://linear.app/acme/issue/ENG-${n + 1}`,
    description: n % 7 === 0 ? "" : "What it is, and how to know it works. ".repeat(20),
    team: { id: "team-eng", key: "ENG" },
    state: { id: type, name: type, type },
    priority: PRIORITIES[n % PRIORITIES.length] ?? 0,
    assignee: { id: "user-ada", name: "Ada Lovelace", handle: "ada" },
    mine: n % 3 === 0,
    labels: [
      { id: "label-bug", name: "bug" },
      { id: "label-ui", name: "ui" },
    ],
    cycle: { id: "cycle-12", number: 12, current: true },
    project: { id: "project-exports", name: "Exports" },
    parent: n % 10 === 0 ? null : { id: "issue-0", key: "ENG-1" },
    estimate: 2,
    dueDate: "2027-01-15",
    branchName: `ada/eng-${n + 1}-issue-number-${n}`,
    attachments: [{ url: "https://gitlab.example.com/team/api/-/merge_requests/42", title: "!42" }],
    blockers: n % 11 === 0 ? [{ id: "issue-1", key: "ENG-2", stateType: "unstarted" }] : [],
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-20T09:00:00.000Z",
    closedAt: null,
  }
}

const workspaceOf = (id: string, remote: string): Workspace => ({
  id,
  name: id,
  path: `/work/${id}`,
  kind: "git",
  remote,
  defaultBranch: "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

const WORKSPACES = [
  workspaceOf("api", "git@git.example.com:acme/api.git"),
  workspaceOf("web", "git@git.example.com:acme/web.git"),
]

const TEAM_RULE: FolderRule = (() => {
  const parsed = parseFilter(ISSUE_FILTER, "team:ENG")
  if (parsed._tag !== "Ok") throw new Error("team:ENG")
  return {
    id: "team-eng",
    text: "team:ENG",
    filter: parsed.filter,
    repository: "git.example.com/acme/web",
  }
})()

const rowOf = (issue: Issue): Row => {
  const row = issueRowOf(issue)
  return { id: row.id, data: "data" in row ? row.data : {} } as Row
}

describe("the issue kind, published", () => {
  it("reads 5,000 issues of the copy in less than 100 ms", () => {
    // What the core publishes asks nothing of the sync: the store's rows alone.
    const kind = issueKind({
      sync: {} as Sync,
      // One rule of a team, read as the server reads it, among two folders.
      folders: {
        choiceOf: (issue: Issue, workspaces: ReadonlyArray<Workspace>) =>
          folderOf(issue, workspaces, [TEAM_RULE], (filter) =>
            issueMatches(filter, issue, { linearViews: [], today: "2026-12-21" }, "ada"),
          ),
      } as unknown as Folders,
      issues: {} as Issues,
      outsideTeams: () => ["WEB"],
      knownTeams: () => ["ENG", "WEB"],
      idOfKey: () => null,
      // No view of mine: what a view costs is the core's matcher, measured with the filter.
      views: { current: () => [], idsOf: () => [], changes: Stream.empty } as unknown as Views,
      following: { current: () => new Map() } as unknown as Following,
      me: () => "ada",
      now: () => Date.parse("2026-12-21T09:00:00.000Z"),
    })
    const rows = Array.from({ length: 5_000 }, (_, n) => rowOf(issueOf(n)))
    const entityOf = kind.store?.entityOf
    assert.isDefined(entityOf)
    // Once to warm the decoder up, as the server is by its first snapshot.
    for (const row of rows.slice(0, 100)) entityOf?.(row)
    // The best of three passes: another test's load on the machine is not the kind's cost.
    let spent = Number.POSITIVE_INFINITY
    let stages = 0
    for (let pass = 0; pass < 3; pass++) {
      const started = performance.now()
      stages = 0
      for (const row of rows) {
        const issue = entityOf?.(row)
        if (issue == null) continue
        kind.identify(issue)
        kind.values(issue)
        stages += kind.stagesOf?.(issue).length ?? 0
        kind.outside?.(issue)
        kind.viewsOf?.(issue)
        kind.branchOf?.(issue)
        kind.hints?.(issue)
        kind.workspaceFor(issue, WORKSPACES)
      }
      spent = Math.min(spent, performance.now() - started)
    }
    assert.strictEqual(stages, 5_000)
    assert.isBelow(spent, 100)
  })
})
