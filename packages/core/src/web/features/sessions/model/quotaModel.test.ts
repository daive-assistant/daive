import { literal, type QuotaView, QuotaWindow } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { holdUntilOf, keyOf, levelOf, shareOf, spendRouteOf, untilReset } from "./quotaModel.ts"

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

  it("leads from who spent to their page, and nowhere for a plugin", () => {
    assert.strictEqual(
      spendRouteOf({ _tag: "Mine", session: "s 1", title: "auth" }),
      "/sessions/s%201",
    )
    assert.strictEqual(
      spendRouteOf({ _tag: "MyRun", run: "r-1", label: literal("x") }),
      "/runs/r-1",
    )
    assert.strictEqual(
      spendRouteOf({ _tag: "Rule", rule: "core/review", label: literal("review-bot") }),
      "/automations?rule=core%2Freview",
    )
    assert.isNull(spendRouteOf({ _tag: "Plugin", plugin: "gitlab" }))
  })

  it("holds automatic work until the reset of the window foreseen, else the session's", () => {
    const view = (patch: Partial<QuotaView>): QuotaView => ({
      windows: [window(71, 5_000)],
      readAt: 0,
      forecast: null,
      spend: [],
      outside: false,
      ...patch,
    })
    assert.strictEqual(holdUntilOf(view({}), 1_000), 5_000)
    assert.strictEqual(
      holdUntilOf(
        view({
          forecast: { window: "week", at: 2_000, earliest: 2_000, latest: 3_000, resetsAt: 9_000 },
        }),
        1_000,
      ),
      9_000,
    )
    assert.isNull(holdUntilOf(view({}), 6_000))
    assert.isNull(holdUntilOf(view({ windows: [window(71, null)] }), 1_000))
  })
})
