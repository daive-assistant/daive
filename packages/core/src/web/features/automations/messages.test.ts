import { CatalogRegistry, copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { AutomationsWebMessages } from "./messages.ts"

describe("the automations' catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(AutomationsWebMessages), [])
  })

  it("counts the runs that wait for my go-ahead, one or many", () => {
    const registry = new CatalogRegistry()
    registry.register(AutomationsWebMessages)
    const said = (count: number) =>
      registry.render(AutomationsWebMessages.text("waiting.count", { count }), "en")
    assert.strictEqual(said(1), "1 run waits for my go-ahead")
    assert.strictEqual(said(3), "3 runs wait for my go-ahead")
  })

  it("counts the events held and those a firing stands for, one or many", () => {
    const registry = new CatalogRegistry()
    registry.register(AutomationsWebMessages)
    const said = (key: "rule.held" | "firing.gathered", count: number) =>
      registry.render(AutomationsWebMessages.text(key, { count }), "en")
    assert.strictEqual(said("rule.held", 1), "1 event waits")
    assert.strictEqual(said("rule.held", 12), "12 events wait")
    assert.strictEqual(said("firing.gathered", 1), "for 1 event")
    assert.strictEqual(said("firing.gathered", 20), "for 20 events")
  })
})
