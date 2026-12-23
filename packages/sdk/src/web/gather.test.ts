import { describe, expect, it } from "vitest"
import { NEW_GATHER } from "../contracts/index.ts"
import { waitsOf, withQuiet } from "./gather.ts"

describe("how a rule gathers its events", () => {
  it("offers waits within bounds, the one it has among them, the longest never under the quiet", () => {
    const waits = waitsOf(60_000)
    expect([waits[0], waits.at(-1)]).toEqual([10_000, 3_600_000])
    expect(waitsOf(45_000)).toContain(45_000)
    expect(waitsOf(300_000, 120_000)[0]).toBe(120_000)
    expect(withQuiet(NEW_GATHER, 120_000)).toEqual({ quietMs: 120_000, atMostMs: 300_000 })
    expect(withQuiet(NEW_GATHER, 600_000)).toEqual({ quietMs: 600_000, atMostMs: 600_000 })
  })
})
