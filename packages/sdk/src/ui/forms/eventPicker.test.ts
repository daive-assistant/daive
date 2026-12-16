import { describe, expect, it } from "vitest"
import { toggledEvents } from "./EventPicker.tsx"

describe("the events ticked in a picker", () => {
  it("keeps them in the order they were ticked", () => {
    expect(toggledEvents(["a"], "b", true)).toEqual(["a", "b"])
    expect(toggledEvents(["a", "b"], "a", true)).toEqual(["a", "b"])
    expect(toggledEvents(["a", "b"], "a", false)).toEqual(["b"])
  })

  it("keeps one at the most when single: the one ticked last", () => {
    expect(toggledEvents(["a"], "b", true, true)).toEqual(["b"])
    expect(toggledEvents([], "a", true, true)).toEqual(["a"])
    expect(toggledEvents(["a"], "a", false, true)).toEqual([])
  })
})
