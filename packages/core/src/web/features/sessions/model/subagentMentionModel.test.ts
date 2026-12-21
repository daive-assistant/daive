import { assert, describe, it } from "@effect/vitest"
import { subagentInsertOf, subagentsOnOf } from "./subagentMentionModel.ts"

const worktree = { path: "/tmp/w", branch: "fix", owned: true }

describe("the @agent- list", () => {
  it("inserts the mention and a space", () => {
    assert.strictEqual(subagentInsertOf("rebase"), "@agent-rebase ")
  })

  it("is titled with the run's target, else the worktree or the workspace", () => {
    assert.deepStrictEqual(subagentsOnOf({ run: "r", worktree: null }, ["team/api!42"]), {
      _tag: "Target",
      label: "team/api!42",
    })
    assert.deepStrictEqual(subagentsOnOf({ run: "r", worktree: null }, []), {
      _tag: "Workspace",
    })
    assert.deepStrictEqual(subagentsOnOf({ run: null, worktree }, ["team/api!42"]), {
      _tag: "Worktree",
    })
    assert.deepStrictEqual(subagentsOnOf({ run: null, worktree: null }, []), {
      _tag: "Workspace",
    })
  })
})
