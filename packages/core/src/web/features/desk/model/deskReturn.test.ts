import { describe, expect, it } from "vitest"
import { backToDeskOf, type DeskReturn } from "./deskReturn.ts"

const kept: DeskReturn = {
  cursor: "request:s1:r1",
  open: "request:s1:r1",
  scrollTop: 240,
  page: "/sessions/s1?request=r1",
}

describe("backToDeskOf", () => {
  it("shows the pill on the page reached, whatever its query became", () => {
    expect(backToDeskOf(kept, "/sessions/s1?request=r1")).toBe("pill")
    expect(backToDeskOf(kept, "/sessions/s1")).toBe("pill")
  })

  it("gives the desk its place back, by the pill or the browser's Back", () => {
    expect(backToDeskOf(kept, "/")).toBe("desk")
    expect(backToDeskOf(kept, "/?x=1")).toBe("desk")
  })

  it("forgets the way back once I go elsewhere", () => {
    expect(backToDeskOf(kept, "/sessions")).toBe("drop")
    expect(backToDeskOf(kept, "/sessions/s2")).toBe("drop")
  })

  it("does nothing without a way back", () => {
    expect(backToDeskOf(null, "/sessions/s1")).toBe("none")
  })
})
