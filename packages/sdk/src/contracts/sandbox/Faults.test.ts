import { assert, describe, it } from "@effect/vitest"
import { activeFaults, type SandboxFault, withFault, withoutFault } from "./Faults.ts"

const quota: SandboxFault = { _tag: "Turn", outcome: "quota" }

describe("the sandbox's faults", () => {
  it("holds one cut and one fault for the turns, in that order", () => {
    let faults: ReadonlyArray<SandboxFault> = []
    faults = withFault(faults, quota, 0)
    faults = withFault(faults, { _tag: "Socket", seconds: 5 }, 1000)
    assert.deepStrictEqual(faults, [{ _tag: "Socket", until: 6000 }, quota])

    // Set again: it replaces the one before, in its place.
    const failing: SandboxFault = { _tag: "Turn", outcome: "fail" }
    faults = withFault(faults, failing, 0)
    assert.deepStrictEqual(faults, [{ _tag: "Socket", until: 6000 }, failing])

    faults = withoutFault(faults, { _tag: "Turn" })
    assert.deepStrictEqual(faults, [{ _tag: "Socket", until: 6000 }])
  })

  it("ends a cut socket by itself", () => {
    const faults = withFault([quota], { _tag: "Socket", seconds: 2 }, 0)
    assert.strictEqual(activeFaults(faults, 1999).length, 2)
    assert.deepStrictEqual(activeFaults(faults, 2000), [quota])
  })
})
