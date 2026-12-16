import { assert, describe, it } from "@effect/vitest"
import {
  isBelow,
  isBranchName,
  isWithin,
  policyIssues,
} from "../../../src/server/workspaces/domain/worktreePolicy.ts"

describe("branch names", () => {
  it("take what git takes", () => {
    for (const name of ["main", "abc-12", "feat/abc-12", "Fix_1.2", "a/b/c"]) {
      assert.isTrue(isBranchName(name), name)
    }
  })

  it("refuse what git refuses, or what would read as an option", () => {
    for (const name of [
      "",
      "-x",
      "a b",
      "a..b",
      "a~1",
      "a^",
      "a:b",
      "a?",
      "a*",
      "a[b",
      "a\\b",
      "a/",
      "/a",
      "a//b",
      "a.",
      "a.lock",
      "a/.b",
      "@",
      "a@{1}",
    ]) {
      assert.isFalse(isBranchName(name), name)
    }
  })
})

describe("worktree policies", () => {
  it("accept the default and a template with a prefix", () => {
    assert.deepStrictEqual(policyIssues({ root: ".claude/worktrees", branch: "{name}" }), [])
    assert.deepStrictEqual(policyIssues({ root: "../trees", branch: "feat/{name|lower}" }), [])
  })

  it("name the field of what is wrong", () => {
    const issues = policyIssues({ root: " ", branch: "fixed" })
    assert.deepStrictEqual(
      issues.map((issue) => [issue.code, issue.at]),
      [
        ["core.workspaces.rootEmpty", "root"],
        ["core.workspaces.templateWithoutName", "branch"],
      ],
    )
    assert.deepStrictEqual(
      policyIssues({ root: "x", branch: "feat {name}" }).map((issue) => issue.code),
      ["core.workspaces.branchInvalid"],
    )
  })
})

describe("containment", () => {
  it("is by path segment, never by prefix of a name", () => {
    assert.isTrue(isWithin("/repo/trees", "/repo/trees/a"))
    assert.isTrue(isWithin("/repo/trees/", "/repo/trees"))
    assert.isFalse(isWithin("/repo/trees", "/repo/trees-old/a"))
    assert.isTrue(isBelow("/repo/trees", "/repo/trees/a"))
    assert.isFalse(isBelow("/repo/trees", "/repo/trees"))
  })
})
