import type { Run } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { DAY_MS, isExpired, purgeable } from "../../../src/server/runs/domain/retention.ts"
import { storedRun } from "./runsKit.ts"

const NOW = 100 * DAY_MS

const idsOf = (runs: ReadonlyArray<Run>) => runs.map((run) => run.id).sort()

describe("runs kept for a settable time ", () => {
  it("lets an ended run go once it ended more than the days kept ago, by its end", () => {
    assert.isTrue(isExpired(storedRun(NOW, "a", "succeeded", 31), NOW, 30))
    assert.isTrue(isExpired(storedRun(NOW, "a", "failed", 31), NOW, 30))
    assert.isTrue(isExpired(storedRun(NOW, "a", "cancelled", 31), NOW, 30))
    assert.isFalse(isExpired(storedRun(NOW, "a", "succeeded", 30), NOW, 30))
    assert.isFalse(isExpired(storedRun(NOW, "a", "succeeded", 29), NOW, 30))
    // Created long ago, ended yesterday: kept.
    assert.isFalse(
      isExpired(storedRun(NOW, "a", "succeeded", 1, { createdAt: NOW - 90 * DAY_MS }), NOW, 30),
    )
  })

  it("never lets one go under way, waiting, interrupted or abandoning", () => {
    for (const status of ["queued", "preparing", "running", "waiting", "interrupted"] as const) {
      assert.isFalse(
        isExpired(storedRun(NOW, "a", status, 90, { endedAt: NOW - 90 * DAY_MS }), NOW, 30),
        status,
      )
    }
    assert.isFalse(isExpired(storedRun(NOW, "a", "cancelled", 90, { abandoning: true }), NOW, 30))
  })

  it("lets a family go only whole: a child stays with its parent, a parent with its child", () => {
    const runs = [
      storedRun(NOW, "old", "succeeded", 40),
      storedRun(NOW, "recent", "succeeded", 2),
      // An old parent whose old children all ended: all three go.
      storedRun(NOW, "parent", "succeeded", 40),
      storedRun(NOW, "child", "succeeded", 45, { parent: "parent" }),
      storedRun(NOW, "grandchild", "failed", 46, { parent: "child" }),
      // An old child of a recent parent stays with it.
      storedRun(NOW, "young-parent", "succeeded", 3),
      storedRun(NOW, "old-child", "succeeded", 50, { parent: "young-parent" }),
      // An old parent whose child is still waiting stays with it.
      storedRun(NOW, "waiting-parent", "failed", 60),
      storedRun(NOW, "waiting-child", "waiting", 60, { parent: "waiting-parent" }),
      // A child whose parent is gone heads its own family.
      storedRun(NOW, "orphan", "succeeded", 40, { parent: "gone" }),
    ]
    assert.deepStrictEqual(idsOf(purgeable(runs, NOW, 30)), [
      "child",
      "grandchild",
      "old",
      "orphan",
      "parent",
    ])
    assert.deepStrictEqual(idsOf(purgeable(runs, NOW, 365)), [])
  })
})
