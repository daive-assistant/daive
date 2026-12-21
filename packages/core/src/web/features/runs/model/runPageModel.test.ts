import { describe, expect, it } from "vitest"
import { bodyOrderOf, shownSessionsOf } from "./runPageModel.ts"

describe("bodyOrderOf", () => {
  it("keeps the core's order, the panel after the conversations, when the kind says nothing", () => {
    const order = bodyOrderOf(undefined, true)
    expect(order.indexOf("conversations")).toBeLessThan(order.indexOf("panel"))
    expect(bodyOrderOf({}, true)).toEqual(order)
    expect(bodyOrderOf({ panelFirst: false }, true)).toEqual(order)
  })

  it("puts the panel under the banners with panelFirst", () => {
    const order = bodyOrderOf({ panelFirst: true }, true)
    expect(order[0]).toBe("panel")
    expect(order.filter((slot) => slot === "panel")).toHaveLength(1)
    expect(new Set(order)).toEqual(new Set(bodyOrderOf(undefined, true)))
  })

  it("has no panel slot for a kind without a panel, whatever it says", () => {
    expect(bodyOrderOf({ panelFirst: true }, false)).not.toContain("panel")
    expect(bodyOrderOf(undefined, false)).not.toContain("panel")
    expect(bodyOrderOf({ panelFirst: true }, false)).toEqual(bodyOrderOf(undefined, false))
  })
})

describe("shownSessionsOf", () => {
  const sessions = ["a", "b", "c"]

  it("shows every session by default and with all", () => {
    expect(shownSessionsOf(sessions, undefined)).toEqual(sessions)
    expect(shownSessionsOf(sessions, { conversations: "all" })).toEqual(sessions)
  })

  it("keeps only the latest with latest", () => {
    expect(shownSessionsOf(sessions, { conversations: "latest" })).toEqual(["c"])
    expect(shownSessionsOf([], { conversations: "latest" })).toEqual([])
  })
})
