import { QuotaWindow } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { keyOf, levelOf, shareOf, untilReset } from "./quotaModel.ts"

const window = (utilization: number, resetsAt: number | null = null, model: string | null = null) =>
  new QuotaWindow({ kind: model === null ? "session" : "model", model, utilization, resetsAt })

describe("quotaModel", () => {
  it("warns from 70 % and alerts from 90 %", () => {
    assert.deepStrictEqual([0, 69, 70, 89, 90, 100].map(levelOf), [
      "ok",
      "ok",
      "warning",
      "warning",
      "critical",
      "critical",
    ])
  })

  it("keeps the share between none and all", () => {
    assert.deepStrictEqual(
      [shareOf(window(-3)), shareOf(window(42)), shareOf(window(120))],
      [0, 0.42, 1],
    )
  })

  it("tells how long until the window starts again, never below zero", () => {
    assert.strictEqual(untilReset(window(1, 5_000), 2_000), 3_000)
    assert.strictEqual(untilReset(window(1, 1_000), 2_000), 0)
    assert.isNull(untilReset(window(1), 2_000))
  })

  it("tells a model's week from the session's", () => {
    assert.strictEqual(keyOf(window(1, null, "Fable")), "model:Fable")
    assert.strictEqual(keyOf(window(1)), "session:")
  })
})
