import { literal, type QuotaReading, QuotaWindow, type SpendOwner } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  outsideOf,
  type Spend,
  spendOf,
} from "../../../../src/server/sessions/domain/quotaSpend.ts"

const NOW = 1_800_000_000_000
const MINUTE = 60_000

const rule: SpendOwner = { _tag: "Rule", rule: "core/review-bot", label: literal("review-bot") }
const mine: SpendOwner = { _tag: "Mine", session: "s-1", title: "auth refactor" }
const plugin = (id: string): SpendOwner => ({ _tag: "Plugin", plugin: id })

const spend = (owner: SpendOwner, usd: number, minutesAgo = 1): Spend => ({
  owner,
  usd,
  at: NOW - minutesAgo * MINUTE,
})

describe("spendOf", () => {
  it("shares what Daive spent among its owners, the top two first", () => {
    const rows = spendOf(
      [spend(rule, 4), spend(mine, 1), spend(rule, 2.1), spend(mine, 1.2), spend(plugin("a"), 1.7)],
      NOW,
    )
    expect(rows.map((row) => row.owner?._tag ?? null)).toEqual(["Rule", "Mine", null])
    expect(rows[0]?.share).toBeCloseTo(0.61)
    expect(rows[1]?.share).toBeCloseTo(0.22)
    expect(rows[2]).toEqual({ owner: null, count: 1, share: expect.closeTo(0.17) })
  })

  it("folds two hundred owners into the two first and the others", () => {
    const many = Array.from({ length: 200 }, (_, i) => spend(plugin(`p${String(i)}`), 1 + i))
    const rows = spendOf(many, NOW)
    expect(rows).toHaveLength(3)
    expect(rows[0]?.owner).toEqual(plugin("p199"))
    expect(rows[1]?.owner).toEqual(plugin("p198"))
    expect(rows[2]?.count).toBe(198)
    expect(rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1)
  })

  it("gives one owner all of it", () => {
    expect(spendOf([spend(rule, 1), spend(rule, 2)], NOW)).toEqual([
      { owner: rule, count: 1, share: 1 },
    ])
  })

  it("forgets what is older than half an hour, and counts nothing spent as no row", () => {
    expect(spendOf([spend(rule, 3, 31)], NOW)).toEqual([])
    expect(spendOf([spend(rule, 0)], NOW)).toEqual([])
    expect(spendOf([], NOW)).toEqual([])
  })
})

describe("outsideOf", () => {
  const reading = (minutesAgo: number, utilization: number, resetsAt = NOW + 60 * MINUTE) =>
    ({
      readAt: NOW - minutesAgo * MINUTE,
      windows: [new QuotaWindow({ kind: "session", model: null, utilization, resetsAt })],
    }) satisfies QuotaReading

  it("says the plan is used elsewhere when the window rose while Daive spent nothing", () => {
    expect(outsideOf([reading(20, 40), reading(0, 42)], [], NOW)).toBe(true)
    expect(outsideOf([reading(20, 40), reading(0, 41)], [], NOW)).toBe(false)
    expect(outsideOf([reading(20, 40), reading(0, 45)], [spend(rule, 0.5)], NOW)).toBe(false)
  })

  it("says nothing across a reset, nor on readings older than half an hour", () => {
    expect(outsideOf([reading(20, 1, NOW - MINUTE), reading(0, 9)], [], NOW)).toBe(false)
    expect(outsideOf([reading(40, 10), reading(0, 30)], [], NOW)).toBe(false)
  })
})
