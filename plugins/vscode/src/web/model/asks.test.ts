import { describe, expect, it } from "vitest"
import { offersCompanion, sessionForMention, sessionRouteOf } from "./asks.ts"

describe("where a mention lands", () => {
  it("goes to the shown session when the folder holds it, else to the folder's latest", () => {
    expect(sessionForMention(["s2", "s1"], "s1")).toBe("s1")
    expect(sessionForMention(["s2", "s1"], "other")).toBe("s2")
    expect(sessionForMention(["s2", "s1"], null)).toBe("s2")
    expect(sessionForMention([], "s1")).toBeNull()
  })

  it("names a session's page, at an event when given", () => {
    expect(sessionRouteOf("s1")).toBe("/sessions/s1")
    expect(sessionRouteOf("s1", 12)).toBe("/sessions/s1?at=12")
  })

  it("offers the extension once, when it is missing or out of date", () => {
    expect(offersCompanion("missing", false)).toBe("add")
    expect(offersCompanion("old", false)).toBe("update")
    expect(offersCompanion("missing", true)).toBeNull()
    expect(offersCompanion("current", false)).toBeNull()
    expect(offersCompanion(null, false)).toBeNull()
  })
})
