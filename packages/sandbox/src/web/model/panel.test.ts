import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_PANEL, formatPanel, parsePanel } from "./panel.ts"

describe("the Devtools panel the browser remembers", () => {
  it("reads back what it wrote", () => {
    const state = { open: true, tab: "faults", size: "large" } as const
    assert.deepStrictEqual(parsePanel(formatPanel(state)), state)
  })

  it("falls back to the defaults on what it cannot read, field by field", () => {
    assert.deepStrictEqual(parsePanel(null), DEFAULT_PANEL)
    assert.deepStrictEqual(parsePanel("not json"), DEFAULT_PANEL)
    assert.deepStrictEqual(parsePanel("[]"), { ...DEFAULT_PANEL })
    assert.deepStrictEqual(parsePanel('{"open":true,"tab":"nowhere","size":"huge"}'), {
      open: true,
      tab: "world",
      size: "compact",
    })
  })

  it("forgets a tab that is no longer there", () => {
    assert.deepStrictEqual(parsePanel('{"open":true,"tab":"scenarios"}').tab, "world")
  })
})
