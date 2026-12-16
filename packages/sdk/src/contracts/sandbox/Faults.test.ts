import { assert, describe, it } from "@effect/vitest"
import {
  activeFaults,
  faultKeyOf,
  remoteFaultOf,
  type SandboxFault,
  withFault,
  withoutFault,
} from "./Faults.ts"

const quota: SandboxFault = { _tag: "Turn", outcome: "quota" }
const slowAcme: SandboxFault = { _tag: "Remote", plugin: "acme", latencyMs: 800, error: null }

describe("the sandbox's faults", () => {
  it("holds one fault per fake remote, one cut and one for the turns, in that order", () => {
    let faults: ReadonlyArray<SandboxFault> = []
    faults = withFault(faults, quota, 0)
    faults = withFault(faults, { _tag: "Socket", seconds: 5 }, 1000)
    faults = withFault(faults, slowAcme, 0)
    faults = withFault(
      faults,
      { _tag: "Remote", plugin: "tracker", latencyMs: 0, error: { _tag: "Unreachable" } },
      0,
    )
    // Set again: it replaces the one before, in its place.
    const failing: SandboxFault = {
      _tag: "Remote",
      plugin: "acme",
      latencyMs: 0,
      error: { _tag: "Status", status: 429, retryAfterSeconds: 30 },
    }
    faults = withFault(faults, failing, 0)
    assert.deepStrictEqual(
      faults.map((one) => (one._tag === "Remote" ? one.plugin : one._tag)),
      ["acme", "tracker", "Socket", "Turn"],
    )
    assert.deepStrictEqual(faults[0], failing)
    assert.deepStrictEqual(faults[2], { _tag: "Socket", until: 6000 })

    const turnFailing: SandboxFault = { _tag: "Turn", outcome: "fail" }
    faults = withFault(faults, turnFailing, 0)
    assert.deepStrictEqual(faults[3], turnFailing)

    faults = withoutFault(faults, { _tag: "Remote", plugin: "tracker" })
    faults = withoutFault(faults, { _tag: "Turn" })
    assert.deepStrictEqual(faults, [failing, { _tag: "Socket", until: 6000 }])
  })

  it("names a fake remote's fault by its plugin", () => {
    assert.deepStrictEqual(faultKeyOf(slowAcme), { _tag: "Remote", plugin: "acme" })
    assert.deepStrictEqual(faultKeyOf(quota), { _tag: "Turn" })
    assert.deepStrictEqual(remoteFaultOf([quota, slowAcme], "acme"), slowAcme)
    assert.isUndefined(remoteFaultOf([quota, slowAcme], "tracker"))
  })

  it("ends a cut socket by itself", () => {
    const faults = withFault([slowAcme, quota], { _tag: "Socket", seconds: 2 }, 0)
    assert.strictEqual(activeFaults(faults, 1999).length, 3)
    assert.deepStrictEqual(activeFaults(faults, 2000), [slowAcme, quota])
  })
})
