import { assert, describe, it } from "@effect/vitest"
import {
  parseLeftRight,
  parseStatus,
  parseWorktrees,
} from "../../../src/server/workspaces/domain/porcelain.ts"

const z = (...records: ReadonlyArray<string>) => `${records.join("\0")}\0`

describe("parseStatus", () => {
  it("reads the branch, its upstream, the distance and every kind of change", () => {
    const status = parseStatus(
      z(
        "# branch.oid 1234567890abcdef",
        "# branch.head feat/eng-1",
        "# branch.upstream origin/feat/eng-1",
        "# branch.ab +2 -3",
        "1 .M N... 100644 100644 100644 aaa bbb src/a file.ts",
        "1 A. N... 000000 100644 100644 000 ccc src/new.ts",
        "2 R. N... 100644 100644 100644 ddd eee R100 src/to.ts",
        "src/from.ts",
        "u UU N... 100644 100644 100644 100644 f1 f2 f3 conflict.ts",
        "? notes.md",
      ),
      false,
    )
    assert.deepStrictEqual(status, {
      branch: "feat/eng-1",
      upstream: "origin/feat/eng-1",
      ahead: 2,
      behind: 3,
      files: [
        { code: " M", path: "src/a file.ts" },
        { code: "A ", path: "src/new.ts" },
        { code: "R ", path: "src/to.ts" },
        { code: "UU", path: "conflict.ts" },
        { code: "??", path: "notes.md" },
      ],
      truncated: false,
    })
  })

  it("says a detached HEAD has no branch, and a branch without upstream is at 0/0", () => {
    const status = parseStatus(z("# branch.oid abc", "# branch.head (detached)"), false)
    assert.deepStrictEqual(
      [status.branch, status.upstream, status.ahead, status.behind],
      [null, null, 0, 0],
    )
  })

  it("drops the record a cut output may have halved, and says it is truncated", () => {
    const status = parseStatus(`${z("# branch.head main", "? a.md")}? b.m`, true)
    assert.deepStrictEqual(status.files, [{ code: "??", path: "a.md" }])
    assert.isTrue(status.truncated)
  })

  it("keeps at most the cap of files", () => {
    const records = Array.from({ length: 5 }, (_, i) => `? f${i}`)
    const status = parseStatus(z("# branch.head main", ...records), false, 3)
    assert.strictEqual(status.files.length, 3)
    assert.isTrue(status.truncated)
  })
})

describe("parseWorktrees", () => {
  const listing = [
    "worktree /repo",
    "HEAD aaa",
    "branch refs/heads/main",
    "",
    "worktree /repo/.claude/worktrees/amp-12",
    "HEAD bbb",
    "branch refs/heads/feat/amp-12",
    "locked being reviewed",
    "",
    "worktree /tmp/gone",
    "HEAD ccc",
    "detached",
    "prunable gitdir file points to non-existent location",
    "",
    "",
  ].join("\0")

  it("reads the main checkout first, branches, locks and missing folders", () => {
    assert.deepStrictEqual(parseWorktrees(listing, false), [
      { path: "/repo", head: "aaa", branch: "main", bare: false, locked: null, prunable: false },
      {
        path: "/repo/.claude/worktrees/amp-12",
        head: "bbb",
        branch: "feat/amp-12",
        bare: false,
        locked: "being reviewed",
        prunable: false,
      },
      { path: "/tmp/gone", head: "ccc", branch: null, bare: false, locked: null, prunable: true },
    ])
  })

  it("drops the last worktree of a cut output", () => {
    const cut = listing.slice(0, listing.indexOf("worktree /tmp/gone") + 12)
    assert.deepStrictEqual(
      parseWorktrees(cut, true).map((it) => it.path),
      ["/repo", "/repo/.claude/worktrees/amp-12"],
    )
  })
})

describe("parseLeftRight", () => {
  it("reads behind on the left and ahead on the right", () => {
    assert.deepStrictEqual(parseLeftRight("2\t5\n"), { behind: 2, ahead: 5 })
    assert.strictEqual(parseLeftRight("fatal"), null)
  })
})
