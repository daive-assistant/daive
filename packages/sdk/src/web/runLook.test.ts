import { assert, describe, it } from "@effect/vitest"
import { runLookOf, STATUS_LOOK } from "./runLook.ts"

describe("runLookOf", () => {
  it("says Abandoning in the status's tone while it abandons", () => {
    assert.deepStrictEqual(runLookOf({ status: "running", abandoning: false }), STATUS_LOOK.running)
    const look = runLookOf({ status: "waiting", abandoning: true })
    assert.deepStrictEqual(
      [look.tone, look.icon, look.label],
      ["waiting", "hand", { key: "core.run.abandoning" }],
    )
  })

  it("says Waiting, neutral, for a run that waits on the world rather than on me", () => {
    const look = runLookOf({ status: "waiting", abandoning: false, waitingForMe: false })
    assert.deepStrictEqual(
      [look.tone, look.icon, look.label],
      ["neutral", "clock", { key: "core.run.waitingWorld" }],
    )
    const mine = runLookOf({ status: "waiting", abandoning: false, waitingForMe: true })
    assert.deepStrictEqual(mine, STATUS_LOOK.waiting)
  })

  it("gives an interrupted run the core's look: waiting, paused", () => {
    assert.deepStrictEqual(
      [STATUS_LOOK.interrupted.tone, STATUS_LOOK.interrupted.icon],
      ["waiting", "pause"],
    )
  })
})
