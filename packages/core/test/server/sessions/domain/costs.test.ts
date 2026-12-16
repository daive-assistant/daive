import { describe, expect, it } from "vitest"
import { totalAfter } from "../../../../src/server/sessions/domain/costs.ts"

describe("totalAfter", () => {
  it("adds a first process's total to nothing", () => {
    expect(totalAfter({ costBefore: 0, continues: null }, 0, 0.02)).toEqual({
      total: 0.02,
      continues: false,
    })
  })

  it("does not count twice a resumed process that carries on from the saved total", () => {
    const first = totalAfter({ costBefore: 0.3, continues: null }, 0.3, 0.32)
    expect(first).toEqual({ total: 0.32, continues: true })
    expect(totalAfter({ costBefore: 0.3, continues: true }, 0.32, 0.35).total).toBe(0.35)
  })

  it("adds what came before to a resumed process that started over", () => {
    const first = totalAfter({ costBefore: 0.3, continues: null }, 0.3, 0.02)
    expect(first.continues).toBe(false)
    expect(first.total).toBeCloseTo(0.32)
    expect(totalAfter({ costBefore: 0.3, continues: false }, 0.32, 0.05).total).toBeCloseTo(0.35)
  })

  it("keeps the session's total for an answer without one, and decides nothing on it", () => {
    expect(totalAfter({ costBefore: 0.3, continues: null }, 0.3, 0)).toEqual({
      total: 0.3,
      continues: null,
    })
    expect(totalAfter({ costBefore: 0.3, continues: false }, 0.4, null).total).toBe(0.4)
  })
})
