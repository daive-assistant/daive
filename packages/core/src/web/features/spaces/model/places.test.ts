import type { SpaceTarget } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  BOARD,
  BUDDY,
  closeSide,
  FIRST_STAGE,
  openFrom,
  type Place,
  placeOfRoute,
  showPlace,
  togglePlace,
} from "./places.ts"

const run: Place = { _tag: "Run", id: "r1" }
const issue: Place = { _tag: "Target", target: { kind: "t.issue", id: "42" } }

describe("the stage of a space", () => {
  it("opens what a pane leads to in the other pane", () => {
    expect(openFrom(FIRST_STAGE, "main", issue)).toEqual({
      main: BOARD,
      beside: issue,
      last: "beside",
    })
    expect(openFrom(FIRST_STAGE, "beside", run)).toEqual({ main: run, beside: BUDDY, last: "main" })
  })

  it("never shows the same thing twice", () => {
    expect(openFrom(FIRST_STAGE, "main", BUDDY)).toEqual({ ...FIRST_STAGE, last: "beside" })
    expect(showPlace(FIRST_STAGE, BUDDY)).toEqual({ ...FIRST_STAGE, last: "beside" })
  })

  it("gives the whole stage to the pane that stays", () => {
    expect(closeSide(FIRST_STAGE, "beside")).toEqual({ main: BOARD, beside: null, last: "main" })
    expect(closeSide(FIRST_STAGE, "main")).toEqual({ main: BUDDY, beside: null, last: "main" })
  })

  it("comes back to the list once nothing is left", () => {
    expect(closeSide({ main: run, beside: null, last: "main" }, "main").main).toEqual(BOARD)
  })

  it("shows Buddy beside, then closes it", () => {
    const closed = togglePlace(FIRST_STAGE, BUDDY)
    expect(closed.beside).toBeNull()
    expect(togglePlace(closed, BUDDY).beside).toEqual(BUDDY)
  })
})

describe("placeOfRoute", () => {
  const item = {
    target: { ref: { kind: "t.issue", id: "42" }, href: "/p/t/issue/42" },
  } as unknown as SpaceTarget
  const lookup = {
    runOfSession: (session: string) => ({ s1: "r1", s2: "step", s9: "r2" })[session] ?? null,
    parentOf: (one: string) => (one === "step" ? "r1" : null),
  }
  const space = { buddy: "s0", runs: ["r1"], targets: [item], lookup }

  it("keeps in the space the links to what it holds", () => {
    expect(placeOfRoute("/runs/r1", space)).toEqual(run)
    expect(placeOfRoute("/runs/step", space)).toEqual({ _tag: "Run", id: "step" })
    expect(placeOfRoute("/sessions/s1?at=3", space)).toEqual({ ...run, session: "s1" })
    expect(placeOfRoute("/sessions/s2", space)).toEqual({ ...run, session: "s2" })
    expect(placeOfRoute("/sessions/s0", space)).toEqual(BUDDY)
    expect(placeOfRoute("/p/t/issue/42", space)).toEqual(issue)
  })

  it("lets every other link go", () => {
    expect(placeOfRoute("/runs/r2", space)).toBeNull()
    expect(placeOfRoute("/sessions/s9", space)).toBeNull()
    expect(placeOfRoute("/settings", space)).toBeNull()
    expect(placeOfRoute("/runs/%E0%A4%A", space)).toBeNull()
  })
})
