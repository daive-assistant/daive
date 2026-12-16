import { remoteFaultOf, type SandboxFault } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  DEFAULT_RETRY_AFTER,
  draftOf,
  faultOfDraft,
  socketCutUntil,
  turnChoiceOf,
} from "./faults.ts"

describe("the faults the Devtools show", () => {
  it("say what the turns do: as written without a fault, else its outcome", () => {
    assert.strictEqual(turnChoiceOf([]), "normal")
    assert.strictEqual(turnChoiceOf([{ _tag: "Socket", until: 5 }]), "normal")
    assert.strictEqual(
      turnChoiceOf([
        { _tag: "Socket", until: 5 },
        { _tag: "Turn", outcome: "quota" },
      ]),
      "quota",
    )
  })

  it("say until when the socket is cut, nothing when it is not", () => {
    assert.strictEqual(socketCutUntil([{ _tag: "Turn", outcome: "fail" }]), null)
    assert.strictEqual(
      socketCutUntil([{ _tag: "Socket", until: 1_700_000_000_000 }]),
      1_700_000_000_000,
    )
  })
})

describe("a fake remote's row", () => {
  it("shows the fault it holds, and a normal remote without", () => {
    const faults: ReadonlyArray<SandboxFault> = [
      {
        _tag: "Remote",
        plugin: "acme",
        latencyMs: 400,
        error: { _tag: "Status", status: 429, retryAfterSeconds: 12 },
      },
      { _tag: "Turn", outcome: "fail" },
    ]
    assert.deepStrictEqual(draftOf(remoteFaultOf(faults, "acme")), {
      latencyMs: 400,
      answer: "429",
      retryAfterSeconds: 12,
    })
    assert.deepStrictEqual(draftOf(remoteFaultOf(faults, "other")), {
      latencyMs: 0,
      answer: "normal",
      retryAfterSeconds: DEFAULT_RETRY_AFTER,
    })
  })

  it("asks for the fault it shows, or for none", () => {
    assert.isNull(faultOfDraft("acme", { latencyMs: 0, answer: "normal", retryAfterSeconds: 5 }))
    assert.isNull(faultOfDraft("acme", { latencyMs: null, answer: "normal", retryAfterSeconds: 5 }))
    assert.deepStrictEqual(
      faultOfDraft("acme", { latencyMs: 250.4, answer: "500", retryAfterSeconds: 5 }),
      {
        _tag: "Remote",
        plugin: "acme",
        latencyMs: 250,
        error: { _tag: "Status", status: 500, retryAfterSeconds: null },
      },
    )
    assert.deepStrictEqual(
      faultOfDraft("acme", { latencyMs: 0, answer: "429", retryAfterSeconds: 7 }),
      {
        _tag: "Remote",
        plugin: "acme",
        latencyMs: 0,
        error: { _tag: "Status", status: 429, retryAfterSeconds: 7 },
      },
    )
    assert.deepStrictEqual(
      faultOfDraft("acme", { latencyMs: 0, answer: "unreachable", retryAfterSeconds: 7 }),
      { _tag: "Remote", plugin: "acme", latencyMs: 0, error: { _tag: "Unreachable" } },
    )
  })
})
