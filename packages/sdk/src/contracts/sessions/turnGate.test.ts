import { describe, expect, it } from "@effect/vitest"
import { nextTurn } from "./turnGate.ts"

describe("nextTurn", () => {
  it("starts nothing when nothing waits", () => {
    expect(nextTurn([], 0, 6)).toBeNull()
  })

  it("starts mine while a place is free, never beyond", () => {
    const mine = [{ id: "a", since: 10, mine: true }]
    expect(nextTurn(mine, 5, 6)).toBe("a")
    expect(nextTurn(mine, 6, 6)).toBeNull()
    expect(nextTurn(mine, 7, 6)).toBeNull()
  })

  it("starts mine first, then the oldest", () => {
    const waiting = [
      { id: "plugin", since: 1, mine: false },
      { id: "late", since: 30, mine: true },
      { id: "early", since: 20, mine: true },
    ]
    expect(nextTurn(waiting, 0, 6)).toBe("early")
    expect(nextTurn(waiting.slice(0, 2), 0, 6)).toBe("late")
  })

  it("starts a turn that is not mine only if a place stays free after it", () => {
    const theirs = [{ id: "plugin", since: 1, mine: false }]
    expect(nextTurn(theirs, 4, 6)).toBe("plugin")
    expect(nextTurn(theirs, 5, 6)).toBeNull()
    expect(nextTurn(theirs, 0, 1)).toBeNull()
  })

  it("does not depend on the order it is given", () => {
    const waiting = [
      { id: "b", since: 5, mine: true },
      { id: "a", since: 5, mine: true },
    ]
    expect(nextTurn(waiting, 0, 6)).toBe("a")
    expect(nextTurn(waiting.toReversed(), 0, 6)).toBe("a")
  })
})
