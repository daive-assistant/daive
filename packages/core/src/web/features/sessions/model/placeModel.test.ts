import { assert, describe, it } from "@effect/vitest"
import { shownPath } from "./placeModel.ts"

describe("shownPath", () => {
  it("shows a worktree from its workspace's folder", () => {
    assert.strictEqual(shownPath("/w/api/.claude/worktrees/x", "/w/api"), ".claude/worktrees/x")
    assert.strictEqual(shownPath("/elsewhere/x", "/w/api"), "/elsewhere/x")
    assert.strictEqual(shownPath("/w/api-x", "/w/api"), "/w/api-x")
  })
})
