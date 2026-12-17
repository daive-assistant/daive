import { CatalogRegistry, copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { AutomationsWebMessages } from "./messages.ts"

describe("the automations' catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(AutomationsWebMessages), [])
  })

  it("counts what it is asked to dismiss, one or many", () => {
    const registry = new CatalogRegistry()
    registry.register(AutomationsWebMessages)
    const said = (count: number) =>
      registry.render(AutomationsWebMessages.text("waiting.confirmDismissAll", { count }), "en")
    assert.strictEqual(said(1), "Dismiss 1 launch")
    assert.strictEqual(said(3), "Dismiss 3 launches")
  })
})
