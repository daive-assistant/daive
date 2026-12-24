import { assert, describe, it } from "@effect/vitest"
import { DEVTOOLS_TABS, parseTab } from "./panel.ts"

describe("the tab of the Devtools the browser remembers", () => {
  it("reads back each tab", () => {
    for (const tab of DEVTOOLS_TABS) assert.strictEqual(parseTab(tab), tab)
  })

  it("falls back to the first on what it does not know", () => {
    assert.strictEqual(parseTab(null), "world")
    assert.strictEqual(parseTab("scenarios"), "world")
    assert.strictEqual(parseTab('{"open":true,"tab":"faults"}'), "world")
  })
})
