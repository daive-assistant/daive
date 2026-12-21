import { isTextKey, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  type RemovalFacts,
  removalRefusals,
  removesBranch,
} from "../../../src/server/workspaces/domain/removal.ts"

const clean: RemovalFacts = {
  main: false,
  owned: true,
  createdBranch: true,
  underRoot: true,
  locked: null,
  prunable: false,
  busy: false,
  changed: 0,
  unique: 0,
  changedCopies: [],
}

const keys = (reasons: ReadonlyArray<Text>) =>
  reasons.map((reason) => (isTextKey(reason) ? reason.key.replace("core.workspaces.", "") : "?"))

describe("removing a worktree", () => {
  it("is allowed only for a clean worktree Daive created, below its root, idle, pushed", () => {
    assert.deepStrictEqual(removalRefusals(clean), [])
  })

  it("never touches the workspace's own folder", () => {
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, main: true, owned: false })), [
      "removal.main",
    ])
  })

  it("refuses a worktree Daive did not create, or outside its root", () => {
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, owned: false })), ["removal.notOwned"])
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, underRoot: false })), [
      "removal.outsideRoot",
    ])
  })

  it("refuses while a session works in it, or while it is locked", () => {
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, busy: true })), ["removal.busy"])
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, locked: "" })), ["removal.locked"])
  })

  it("refuses when work would be lost: changed files, commits nowhere else", () => {
    const reasons = removalRefusals({ ...clean, changed: 3, unique: 2 })
    assert.deepStrictEqual(keys(reasons), ["removal.changed", "removal.unpushed"])
    const [changed] = reasons
    assert.deepStrictEqual(changed !== undefined && isTextKey(changed) ? changed.params : null, {
      count: 3,
    })
  })

  it("refuses when git cannot tell", () => {
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, changed: null })), [
      "removal.unreadable",
    ])
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, unique: null })), [
      "removal.unreadable",
    ])
  })

  it("says a gone folder has nothing to remove", () => {
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, prunable: true })), ["removal.gone"])
  })

  it("forced, takes any worktree but the main folder, a gone one, or one a session works in", () => {
    const force = { force: true }
    const risky = { ...clean, owned: false, underRoot: false, locked: "usb", changed: 3, unique: 2 }
    assert.deepStrictEqual(removalRefusals(risky, force), [])
    assert.deepStrictEqual(removalRefusals({ ...clean, changed: null, unique: null }, force), [])
    assert.deepStrictEqual(keys(removalRefusals({ ...risky, busy: true }, force)), ["removal.busy"])
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, main: true }, force)), ["removal.main"])
    assert.deepStrictEqual(keys(removalRefusals({ ...clean, prunable: true }, force)), [
      "removal.gone",
    ])
  })

  it("takes the branch along only when Daive created it and its commits live elsewhere", () => {
    assert.isTrue(removesBranch(clean))
    assert.isFalse(removesBranch({ ...clean, unique: 2 }))
    assert.isFalse(removesBranch({ ...clean, unique: null }))
    assert.isFalse(removesBranch({ ...clean, owned: false }))
    assert.isFalse(removesBranch({ ...clean, createdBranch: false }))
  })

  it("refuses a worktree whose copy Daive made changed since, unless forced", () => {
    const changed = { ...clean, changedCopies: [".env.local"] }
    assert.deepStrictEqual(keys(removalRefusals(changed)), ["removal.copiesChanged"])
    assert.deepStrictEqual(removalRefusals(changed, { force: true }), [])
  })
})
