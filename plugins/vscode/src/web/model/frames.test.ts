import { describe, expect, it } from "vitest"
import { clipPathOf, framesKept, HIDDEN_AT_MOST_MS, KEPT_AWAY_MS, nextChangeOf } from "./frames.ts"

const NOW = 1_000_000_000

describe("framesKept", () => {
  it("keeps the frame whose place is on the page", () => {
    expect(framesKept(NOW, [{ folder: "/api", leftAt: null }], null)).toEqual(["/api"])
  })

  it("keeps one frame whose place is gone, for 5 minutes", () => {
    const places = [
      { folder: "/api", leftAt: null },
      { folder: "/web", leftAt: NOW - 60_000 },
      { folder: "/docs", leftAt: NOW - 30_000 },
    ]
    // Only the one left last, beside the one seen.
    expect(framesKept(NOW, places, null)).toEqual(["/api", "/docs"])
    expect(framesKept(NOW + KEPT_AWAY_MS - 30_001, places, null)).toEqual(["/api", "/docs"])
    expect(framesKept(NOW + KEPT_AWAY_MS, places, null)).toEqual(["/api"])
  })

  it("keeps the frame of a place that just left when nothing is seen", () => {
    expect(framesKept(NOW, [{ folder: "/api", leftAt: NOW - 1 }], null)).toEqual(["/api"])
  })

  it("unmounts every frame once the document was hidden 10 minutes", () => {
    const places = [
      { folder: "/api", leftAt: null },
      { folder: "/web", leftAt: NOW - 1_000 },
    ]
    expect(framesKept(NOW + 1_000, places, NOW)).toEqual(["/api", "/web"])
    expect(framesKept(NOW + HIDDEN_AT_MOST_MS - 1, places, NOW)).toEqual(["/api"])
    expect(framesKept(NOW + HIDDEN_AT_MOST_MS, places, NOW)).toEqual([])
  })

  it("says when it may change", () => {
    const places = [{ folder: "/web", leftAt: NOW - 1_000 }]
    expect(nextChangeOf(NOW, places, null)).toBe(NOW - 1_000 + KEPT_AWAY_MS)
    expect(nextChangeOf(NOW, places, NOW)).toBe(NOW - 1_000 + KEPT_AWAY_MS)
    expect(nextChangeOf(NOW, [], NOW)).toBe(NOW + HIDDEN_AT_MOST_MS)
    expect(nextChangeOf(NOW, [{ folder: "/api", leftAt: null }], null)).toBeNull()
  })
})

describe("clipPathOf", () => {
  const box = { top: 100, left: 600, width: 800, height: 600 }

  it("crops what the ancestor hides, with its corners", () => {
    const clip = { top: 120, left: 600, width: 700, height: 560 }
    expect(clipPathOf(box, clip, "8px")).toBe("inset(20px 100px 20px 0px round 8px)")
  })

  it("is nothing without a crop or corners", () => {
    expect(clipPathOf(box, null, "0px")).toBe("none")
    expect(clipPathOf(box, null, "6px")).toBe("inset(0 round 6px)")
  })
})
