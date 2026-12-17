import type { Run, RunStatus } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { childSessionsToClose, rootsOver } from "../../../src/server/runs/domain/childSessions.ts"
import { storedRun } from "./runsKit.ts"

const NOW = 1_000_000_000

/** The run `id` of `status`, created `at` ms after the others, with `patch`. */
const run = (id: string, status: RunStatus, at: number, patch: Partial<Run> = {}): Run => ({
  ...storedRun(NOW, id, status, 0),
  createdAt: NOW + at,
  ...patch,
})

const mapOf = (...runs: ReadonlyArray<Run>) => new Map(runs.map((one) => [one.id, one]))

describe("the sessions of a run's steps, closed once it is over for good ", () => {
  it("closes those of every step over for good, oldest first, never the root's own", () => {
    const all = mapOf(
      run("root", "succeeded", 0, { sessions: ["s-root"] }),
      run("b", "succeeded", 2, { parent: "root", sessions: ["s-b"] }),
      run("a", "cancelled", 1, { parent: "root", sessions: ["s-a1", "s-a2"] }),
      run("a.1", "succeeded", 3, { parent: "a", sessions: ["s-a.1"] }),
      run("other", "succeeded", 0, { sessions: ["s-other"] }),
    )
    assert.deepStrictEqual(childSessionsToClose(all, "root"), ["s-a1", "s-a2", "s-b", "s-a.1"])
  })

  it("closes nothing while the root may go on: failed, interrupted, under way, or a step", () => {
    for (const status of ["failed", "interrupted", "running", "waiting"] as const) {
      const all = mapOf(
        run("root", status, 0),
        run("a", "succeeded", 1, { parent: "root", sessions: ["s-a"] }),
      )
      assert.deepStrictEqual(childSessionsToClose(all, "root"), [], status)
    }
    const all = mapOf(
      run("root", "succeeded", 0),
      run("a", "succeeded", 1, { parent: "root", sessions: ["s-a"] }),
    )
    assert.deepStrictEqual(childSessionsToClose(all, "a"), [])
    assert.deepStrictEqual(childSessionsToClose(all, "gone"), [])
  })

  it("keeps the sessions of a step that may still need them, even shared with one over", () => {
    const all = mapOf(
      run("root", "succeeded", 0),
      run("failed", "failed", 1, { parent: "root", sessions: ["s-failed"] }),
      run("cut", "interrupted", 2, { parent: "root", sessions: ["s-cut", "s-shared"] }),
      run("live", "waiting", 3, { parent: "root", sessions: ["s-live"] }),
      run("done", "succeeded", 4, { parent: "root", sessions: ["s-done", "s-shared"] }),
    )
    assert.deepStrictEqual(childSessionsToClose(all, "root"), ["s-done"])
  })

  it("names the root of each run that went over for good, once, and only on that change", () => {
    const before = mapOf(
      run("root", "running", 0),
      run("a", "running", 1, { parent: "root" }),
      run("b", "running", 2, { parent: "root" }),
      run("c", "running", 3, { parent: "root" }),
      run("over", "succeeded", 0),
      run("solo", "waiting", 0),
    )
    const after = mapOf(
      run("root", "running", 0),
      run("a", "succeeded", 1, { parent: "root" }),
      run("b", "cancelled", 2, { parent: "root" }),
      run("c", "failed", 3, { parent: "root" }),
      run("over", "succeeded", 0),
      run("solo", "succeeded", 0),
      run("new", "succeeded", 0),
    )
    assert.deepStrictEqual(rootsOver(before, after), ["root", "solo"])
    assert.deepStrictEqual(rootsOver(after, after), [])
  })
})
