import { assert, describe, it } from "@effect/vitest"
import { checkStampKey, secondTryWorth } from "../../../src/server/runs/domain/checkStamps.ts"

describe("the stamps of a run's checks", () => {
  it("are kept under a key of the run", () => {
    assert.strictEqual(checkStampKey("r_1"), "check-r_1")
  })

  it("try again a command that ran and failed, never one that passed, timed out or could not run", () => {
    assert.isTrue(secondTryWorth({ _tag: "Exited", code: 1 }))
    assert.isTrue(secondTryWorth({ _tag: "Exited", code: 3 }))
    assert.isFalse(secondTryWorth({ _tag: "Exited", code: 0 }))
    assert.isFalse(secondTryWorth({ _tag: "Exited", code: 126 }))
    assert.isFalse(secondTryWorth({ _tag: "Exited", code: 127 }))
    assert.isFalse(secondTryWorth({ _tag: "TimedOut", seconds: 1 }))
    assert.isFalse(secondTryWorth({ _tag: "NotStarted", reason: "no shell" }))
  })
})
