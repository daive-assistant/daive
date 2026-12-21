import type { FolderListing, Session, Workspace, Worktree } from "@daive/sdk/contracts"
import { DEFAULT_WORKTREE_RECIPE } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  branchOfRoute,
  codeLabelOf,
  codeToneOf,
  codeWordOf,
  folderChoicesOf,
  folderNameOf,
  forcedRemovalBlockOf,
  inFolder,
  inWorkspace,
  isWorkedIn,
  latestSessionsOf,
  ownedWorktreeOf,
  policyPreviewOf,
  preparedStateOf,
  prunableCountOf,
  radarOf,
  remoteLabelOf,
  removalBlockOf,
  SIDEBAR_WORKSPACES,
  sessionCountsOf,
  sessionsPageOf,
  sidebarWorkspacesOf,
  whereInOf,
  workspaceIdPreview,
  workspaceOfPath,
  worktreeLabelOf,
  worktreeMarksOf,
  worktreePlaceOf,
  worktreeRouteOf,
} from "./workspacesModel.ts"

const workspace: Workspace = {
  id: "api",
  name: "api",
  path: "/home/ada/code/api",
  kind: "git",
  remote: "git@git.example.com:team/api.git",
  defaultBranch: "main",
  available: true,
  worktrees: { root: ".claude/worktrees", branch: "{name}" },
  recipe: DEFAULT_WORKTREE_RECIPE,
  addedAt: 0,
}

const session = (id: string, over: Partial<Session> = {}): Session =>
  ({
    id,
    title: id,
    cwd: workspace.path,
    status: "idle",
    workspace: "api",
    updatedAt: 0,
    ...over,
  }) as Session

const worktree = (over: Partial<Worktree> = {}): Worktree => ({
  workspace: "api",
  path: "/home/ada/code/api/.claude/worktrees/abc-12",
  branch: "abc-12",
  owned: true,
  locked: null,
  prunable: false,
  ahead: 1,
  behind: 0,
  dirty: 0,
  prepared: null,
  answering: [],
  ...over,
})

describe("a workspace's row", () => {
  it("names its remote by host and path", () => {
    expect(remoteLabelOf("git@git.example.com:team/api.git")).toBe("git.example.com/team/api")
    expect(remoteLabelOf("https://user@git.example.org/a/b/c.git")).toBe("git.example.org/a/b/c")
    expect(remoteLabelOf("/srv/git/team/api.git")).toBe("team/api")
    expect(remoteLabelOf(null)).toBeNull()
  })

  it("counts its sessions, working and waiting", () => {
    const sessions = [
      session("a", { status: "running" }),
      session("b", { status: "waiting" }),
      session("c"),
      session("d", { workspace: "web", status: "running" }),
    ]
    expect(sessionCountsOf(sessions, "api")).toEqual({ total: 3, working: 1, waiting: 1 })
  })

  it("does not count as working a turn that waits for Claude's usage limit", () => {
    const pause = { window: "session", model: null, since: 1, until: 9, refusals: 1 } as const
    const sessions = [
      session("a", { status: "running", pause }),
      session("b", { status: "running" }),
    ]
    expect(sessionCountsOf(sessions, "api").working).toBe(1)
  })
})

describe("the sessions of a workspace page", () => {
  const sessions = Array.from({ length: 25 }, (_, n) =>
    session(`s${n}`, { title: n === 3 ? "Café refactor" : `Session ${n}`, updatedAt: n }),
  )

  it("shows the latest first, a page at a time", () => {
    const page = sessionsPageOf(sessions, inWorkspace("api"), "", 10)
    expect(page.shown.map((one) => one.id).slice(0, 2)).toEqual(["s24", "s23"])
    expect([page.shown.length, page.matching, page.total]).toEqual([10, 25, 25])
  })

  it("searches titles, case and accents ignored", () => {
    const page = sessionsPageOf(sessions, inWorkspace("api"), "  cafe ", 10)
    expect(page.shown.map((one) => one.id)).toEqual(["s3"])
    expect(page.total).toBe(25)
  })

  it("finds a worktree's sessions by their folder", () => {
    const inside = session("in", { cwd: "/w/abc-12/src" })
    const beside = session("beside", { cwd: "/w/abc-12-old" })
    expect([inside, beside].filter(inFolder("/w/abc-12")).map((one) => one.id)).toEqual(["in"])
  })
})

describe("the latest sessions of a workspace", () => {
  it("puts what waits for me, then what runs, then the latest, five of them", () => {
    const all = [
      session("old", { updatedAt: 1, pending: [] }),
      session("new", { updatedAt: 9, pending: [] }),
      session("runs", { updatedAt: 2, status: "running", pending: [] }),
      session("asks", { updatedAt: 0, status: "idle", pending: [{} as never] }),
      session("elsewhere", { updatedAt: 10, workspace: "web", pending: [] }),
    ]
    const latest = latestSessionsOf(all, (one) => one.workspace === "api", 3)
    expect(latest.shown.map((one) => one.id)).toEqual(["asks", "runs", "new"])
    expect(latest.total).toBe(4)
  })

  it("says where a session works under the folder", () => {
    expect(whereInOf("/code/api", "/code/api")).toBeNull()
    expect(whereInOf("/code/api/.claude/worktrees/x", "/code/api")).toBe(".claude/worktrees/x")
    expect(whereInOf("/elsewhere", "/code/api")).toBe("/elsewhere")
  })
})

describe("the Add workspace dialog", () => {
  const listing: FolderListing = {
    path: "/home/ada/code",
    parent: "/home/ada",
    isRepository: false,
    folders: [
      { name: "api", isRepository: true },
      { name: "notes", isRepository: false },
    ],
  }

  it("marks repositories and the folders already added", () => {
    expect(folderChoicesOf(listing, [workspace])).toEqual([
      { name: "api", path: "/home/ada/code/api", isRepository: true, addedAs: "api" },
      { name: "notes", path: "/home/ada/code/notes", isRepository: false, addedAs: null },
    ])
  })

  it("offers the folder's name, and previews the id the server will give", () => {
    expect(folderNameOf("~/code/api/")).toBe("api")
    expect(workspaceIdPreview("My API (v2)", new Set())).toBe("my-api-v2")
    expect(workspaceIdPreview("Café", new Set())).toBe("cafe")
    expect(workspaceIdPreview("api", new Set(["api"]))).toBe("api-2")
    expect(workspaceIdPreview("!!!", new Set())).toBe("workspace")
  })
})

describe("the worktree policy preview", () => {
  it("gives the branch and the folder of ABC-12", () => {
    expect(
      policyPreviewOf(workspace, { root: ".claude/worktrees", branch: "feat/{name|lower}" }),
    ).toEqual({
      branch: "feat/abc-12",
      path: "/home/ada/code/api/.claude/worktrees/ABC-12",
    })
    expect(policyPreviewOf(workspace, { root: "/trees", branch: "{name}" }).path).toBe(
      "/trees/ABC-12",
    )
  })
})

describe("a worktree row", () => {
  it("marks a gone folder, an unreadable state and a lock", () => {
    expect(worktreeMarksOf(worktree())).toEqual([])
    expect(worktreeMarksOf(worktree({ prunable: true, dirty: null }))).toEqual(["gone"])
    expect(worktreeMarksOf(worktree({ dirty: null, locked: "review" }))).toEqual([
      "unreadable",
      "locked",
    ])
  })

  it("offers deletion only for a worktree Daive created and that is not locked", () => {
    expect(removalBlockOf(worktree())).toBeNull()
    expect(removalBlockOf(worktree({ owned: false }))).toBe("notOwned")
    expect(removalBlockOf(worktree({ locked: "" }))).toBe("locked")
  })

  it("forced from the Worktrees panel, stops only on a gone folder or a session at work", () => {
    const tree = worktree()
    expect(forcedRemovalBlockOf(worktree({ owned: false, locked: "usb", dirty: 3 }), [])).toBeNull()
    expect(forcedRemovalBlockOf(worktree({ prunable: true }), [])).toBe("gone")
    const running = session("s1", { cwd: tree.path, status: "running" })
    expect(forcedRemovalBlockOf(tree, [running])).toBe("busy")
    const open = session("s2", {
      cwd: "/x",
      worktree: { path: tree.path, branch: "abc-12", owned: true },
      live: true,
    })
    expect(isWorkedIn([open], tree.path)).toBe(true)
    expect(isWorkedIn([session("s3", { cwd: tree.path, status: "idle" })], tree.path)).toBe(false)
  })

  it("counts the worktrees a prune forgets, and names a detached one by its folder", () => {
    expect(prunableCountOf([worktree(), worktree({ prunable: true })])).toBe(1)
    expect(worktreeLabelOf({ path: "/a/trees/look/", branch: null })).toBe("look")
    expect(worktreeLabelOf({ path: "/a/trees/look", branch: "abc-1" })).toBe("abc-1")
  })

  it("routes a branch with slashes, and reads it back", () => {
    const route = worktreeRouteOf("api", "feat/abc 12")
    expect(route).toBe("/workspaces/api/worktrees/feat/abc%2012")
    expect(branchOfRoute(route.slice("/workspaces/api/worktrees/".length))).toBe("feat/abc 12")
  })

  it("finds the owned worktree a session works in", () => {
    const owned = worktree()
    const theirs = worktree({ path: "/elsewhere", owned: false, branch: "x" })
    expect(ownedWorktreeOf([theirs, owned], `${owned.path}/src`)).toBe(owned)
    expect(ownedWorktreeOf([theirs], "/elsewhere")).toBeUndefined()
  })
})

describe("a changed file", () => {
  it("shows its porcelain code, and its tone", () => {
    expect(codeLabelOf({ path: "a", code: " M" })).toBe("M")
    expect(codeLabelOf({ path: "a", code: "A " })).toBe("A")
    expect(codeLabelOf({ path: "a", code: "??" })).toBe("??")
    expect(codeLabelOf({ path: "a", code: "UU" })).toBe("UU")
    expect(codeLabelOf({ path: "a", code: "AA" })).toBe("UU")
    expect(codeToneOf({ path: "a", code: "??" })).toBe("success")
    expect(codeToneOf({ path: "a", code: " D" })).toBe("danger")
    expect(codeToneOf({ path: "a", code: "M " })).toBe("warning")
  })

  it("says in a word what happened to it", () => {
    expect(codeWordOf({ path: "a", code: " M" })).toBe("modified")
    expect(codeWordOf({ path: "a", code: "??" })).toBe("untracked")
    expect(codeWordOf({ path: "a", code: "A " })).toBe("added")
    expect(codeWordOf({ path: "a", code: " D" })).toBe("deleted")
    expect(codeWordOf({ path: "a", code: "AA" })).toBe("conflict")
    expect(codeWordOf({ path: "a", code: "T " })).toBe("changed")
  })
})

describe("the workspaces of the sidebar", () => {
  const named = (id: string, addedAt: number): Workspace => ({
    ...workspace,
    id,
    name: id,
    addedAt,
  })

  it("lists the latest active first, a session's activity before when it was added", () => {
    const listed = sidebarWorkspacesOf(
      [named("api", 10), named("web", 20), named("docs", 5)],
      [
        session("s1", { workspace: "api", updatedAt: 100, status: "running" }),
        session("s2", { workspace: "api", updatedAt: 50, status: "waiting" }),
      ],
    )
    expect(listed.shown.map((it) => it.workspace.id)).toEqual(["api", "web", "docs"])
    expect(listed.shown[0]?.counts).toEqual({ total: 2, working: 1, waiting: 1 })
    expect(listed.more).toBe(false)
  })

  it("shows at most eight, and says others are left out", () => {
    const many = Array.from({ length: SIDEBAR_WORKSPACES + 1 }, (_, n) => named(`w${n}`, n))
    const listed = sidebarWorkspacesOf(many, [])
    expect(listed.shown).toHaveLength(SIDEBAR_WORKSPACES)
    expect(listed.shown[0]?.workspace.id).toBe(`w${SIDEBAR_WORKSPACES}`)
    expect(listed.more).toBe(true)
  })
})

describe("the workspace a page is about", () => {
  it("reads it from the workspace, worktree and settings pages only", () => {
    expect(workspaceOfPath("/workspaces/api")).toBe("api")
    expect(workspaceOfPath("/workspaces/my%20api/worktrees/feat/x")).toBe("my api")
    expect(workspaceOfPath("/settings/workspaces/api")).toBe("api")
    expect(workspaceOfPath("/workspaces?add=1")).toBeNull()
    expect(workspaceOfPath("/sessions")).toBeNull()
  })
})

describe("radarOf", () => {
  it("finds the files changed in two copies, by path", () => {
    expect(
      radarOf([
        { label: "main", files: ["src/a.ts", "src/b.ts"] },
        { label: "abc-12", files: ["src/b.ts"] },
        { label: "webhooks", files: ["docs/x.md", "src/a.ts"] },
      ]),
    ).toEqual({
      compared: 3,
      shared: [
        { path: "src/a.ts", lots: ["main", "webhooks"] },
        { path: "src/b.ts", lots: ["main", "abc-12"] },
      ],
    })
  })

  it("says nothing is shared when each file is in one copy", () => {
    expect(
      radarOf([
        { label: "main", files: [] },
        { label: "x", files: ["a", "a"] },
      ]),
    ).toEqual({
      compared: 2,
      shared: [],
    })
  })
})

describe("worktreePlaceOf", () => {
  it("shows a worktree inside the workspace by its relative folder", () => {
    expect(worktreePlaceOf("/r/api", "/r/api/.claude/worktrees/abc-12")).toBe(
      ".claude/worktrees/abc-12",
    )
    expect(worktreePlaceOf("/r/api", "/elsewhere/api-x")).toBe("/elsewhere/api-x")
    expect(worktreePlaceOf("/r/api", "/r/api-other")).toBe("/r/api-other")
  })
})

describe("a worktree's preparation", () => {
  const prepared = {
    state: "ready" as const,
    startedAt: 1_000,
    endedAt: 2_400,
    copied: [{ path: ".env.local", size: 10, mtimeMs: 1 }],
    cloned: ["node_modules"],
    skipped: [],
    more: 0,
    heldBack: false,
    staleLockfile: null,
    ports: null,
    setup: null,
    run: "r1",
  }

  it("tells nothing of a worktree Daive did not prepare", () => {
    expect(preparedStateOf(null)).toBeNull()
  })

  it("tells how long it took, and what was left out", () => {
    expect(preparedStateOf(prepared)).toEqual({
      _tag: "ready",
      ms: 1_400,
      leftOut: 0,
      heldBack: false,
      setupFailed: null,
    })
    expect(
      preparedStateOf({
        ...prepared,
        heldBack: true,
        skipped: [{ path: ".env.local", why: { literal: "not mine" } }],
      }),
    ).toEqual({ _tag: "ready", ms: 1_400, leftOut: 1, heldBack: true, setupFailed: null })
  })

  it("tells a setup that failed, with the run whose log holds what it printed", () => {
    const setup = { command: "make", durationMs: 10, why: null }
    expect(
      preparedStateOf({ ...prepared, setup: { ...setup, state: "failed", exitCode: 3 } }),
    ).toMatchObject({ _tag: "ready", setupFailed: { exitCode: 3, why: null, run: "r1" } })
    expect(
      preparedStateOf({ ...prepared, setup: { ...setup, state: "done", exitCode: 0 } }),
    ).toMatchObject({ setupFailed: null })
    expect(
      preparedStateOf({ ...prepared, setup: { ...setup, state: "notRun", exitCode: null } }),
    ).toMatchObject({ setupFailed: null })
  })

  it("tells it is under way, with its run, or interrupted", () => {
    expect(preparedStateOf({ ...prepared, state: "preparing", endedAt: null })).toEqual({
      _tag: "preparing",
      run: "r1",
    })
    expect(preparedStateOf({ ...prepared, state: "interrupted" })).toEqual({ _tag: "interrupted" })
  })
})
