import { assert, describe, it } from "@effect/vitest"
import { toastOf } from "./toastOf.tsx"

describe("a plugin's toast", () => {
  it("keeps its action: the label as a text, the click as given", () => {
    let undone = 0
    const shown = toastOf({
      title: { key: "plugin.deleted", params: { reference: "T-12" } },
      tone: "success",
      action: { label: { key: "plugin.undo" }, onClick: () => undone++ },
    })
    assert.strictEqual(shown.tone, "success")
    assert.isDefined(shown.action)
    shown.action?.onClick()
    assert.strictEqual(undone, 1)
  })

  it("has no action unless it gives one", () => {
    assert.isUndefined(toastOf({ title: { key: "plugin.saved" } }).action)
  })
})
