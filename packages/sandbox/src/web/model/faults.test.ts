import { assert, describe, it } from "@effect/vitest"
import { socketCutUntil, turnChoiceOf } from "./faults.ts"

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
