import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_WORKTREE_RECIPE } from "./Recipe.ts"
import {
  branchFor,
  branchSlugOf,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  remotePathOf,
  type Workspace,
  workspacesOfRemote,
  worktreeFolderOf,
  worktreePathFor,
} from "./Workspace.ts"

const workspace = (root: string): Workspace => ({
  id: "api",
  name: "api",
  path: "/home/me/code/api",
  kind: "git",
  remote: null,
  defaultBranch: "main",
  available: true,
  worktrees: { root, branch: "{name}" },
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

describe("remotePathOf", () => {
  it("reads scp-like, https and ssh remotes", () => {
    const expected = { host: "git.example.com", path: "team/api" }
    assert.deepStrictEqual(remotePathOf("git@git.example.com:team/api.git"), expected)
    assert.deepStrictEqual(remotePathOf("https://git.example.com/team/api.git"), expected)
    assert.deepStrictEqual(remotePathOf("https://git.example.com/team/api"), expected)
    assert.deepStrictEqual(remotePathOf("https://oauth2:token@Git.Example.com/team/api/"), expected)
    assert.deepStrictEqual(remotePathOf("ssh://git@git.example.com:2222/team/api.git"), expected)
    assert.deepStrictEqual(remotePathOf("git.example.com:team/api"), expected)
  })

  it("keeps nested groups", () => {
    assert.deepStrictEqual(remotePathOf("git@git.example.org:a/b/c.git"), {
      host: "git.example.org",
      path: "a/b/c",
    })
  })

  it("gives null for what is not a remote", () => {
    assert.strictEqual(remotePathOf(""), null)
    assert.strictEqual(remotePathOf("/local/path/repo.git"), null)
    assert.strictEqual(remotePathOf("file:///local/repo.git"), null)
    assert.strictEqual(remotePathOf("https://git.example.com/"), null)
  })
})

describe("workspacesOfRemote", () => {
  const at = (id: string, remote: string | null) => ({ id, remote })
  const idsOf = (host: string, path: string, all: ReadonlyArray<ReturnType<typeof at>>) =>
    workspacesOfRemote(all, { host, path }).map((one) => one.id)

  it("tells two forges with the same path apart, whatever the case", () => {
    const all = [
      at("hub", "git@github.com:Team/API.git"),
      at("lab", "https://gitlab.com/team/api"),
      at("over443", "ssh://git@ssh.github.com:443/team/api.git"),
      at("other", "git@github.com:team/api-docs.git"),
      at("none", null),
    ]
    assert.deepStrictEqual(idsOf("GitHub.com", "team/api", all), ["hub", "over443"])
    assert.deepStrictEqual(idsOf("gitlab.com", "team/api", all), ["lab"])
  })

  it("judges a remote on disk by the end of its path", () => {
    const all = [
      at("disk", "/srv/git/team/api.git"),
      at("url", "file:///srv/git/team/api"),
      at("longer", "/srv/git/my-team/api.git"),
    ]
    assert.deepStrictEqual(idsOf("github.com", "team/api", all), ["disk", "url"])
  })
})

describe("branchSlugOf", () => {
  it("gives the name as a git branch takes it: lower case, hyphens", () => {
    assert.strictEqual(
      branchSlugOf("Quick fix of the café's rounding / VAT !"),
      "quick-fix-of-the-cafe-s-rounding-vat",
    )
    assert.strictEqual(branchSlugOf("  Café 2026  "), "cafe-2026")
    assert.strictEqual(branchSlugOf("XYZ-7"), "xyz-7")
    assert.strictEqual(branchSlugOf("a".repeat(80)), "a".repeat(64))
  })

  it("gives nothing when the name holds no letter nor digit", () => {
    assert.strictEqual(branchSlugOf("!!!"), "")
    assert.strictEqual(branchSlugOf(" / "), "")
  })
})

describe("branchFor", () => {
  it("fills the template with the slug of the name", () => {
    assert.strictEqual(branchFor(DEFAULT_WORKTREE_POLICY, "XYZ-7"), "xyz-7")
    assert.strictEqual(
      branchFor(DEFAULT_WORKTREE_POLICY, "Quick fix of the café's rounding / VAT !"),
      "quick-fix-of-the-cafe-s-rounding-vat",
    )
    assert.strictEqual(branchFor({ root: "", branch: "feat/{name|lower}" }, "XYZ-7"), "feat/xyz-7")
    assert.strictEqual(
      branchFor({ root: "", branch: "fix/{name|slug}" }, "Fix the café 2026"),
      "fix/fix-the-cafe-2026",
    )
  })

  it("never gives a branch with a space, whatever the template", () => {
    for (const branch of ["{name}", "{name|lower}", "{name|slug}", "feat/{name}"]) {
      assert.notMatch(branchFor({ root: "", branch }, "My test session"), /\s/)
    }
  })
})

describe("worktreePathFor", () => {
  it("puts the worktree under the root, relative to the workspace", () => {
    assert.strictEqual(
      worktreePathFor(workspace(".claude/worktrees"), "feat/xyz-1"),
      "/home/me/code/api/.claude/worktrees/feat-xyz-1",
    )
    assert.strictEqual(worktreePathFor(workspace("./trees/"), "x"), "/home/me/code/api/trees/x")
  })

  it("takes an absolute root as is", () => {
    assert.strictEqual(worktreePathFor(workspace("/tmp/trees"), "café"), "/tmp/trees/cafe")
  })

  it("never climbs out of the root", () => {
    assert.strictEqual(worktreeFolderOf("../../etc"), "etc")
    assert.strictEqual(worktreeFolderOf(".."), "worktree")
    assert.strictEqual(worktreeFolderOf("///"), "worktree")
    assert.strictEqual(worktreeFolderOf("a".repeat(100)).length, 64)
  })
})
