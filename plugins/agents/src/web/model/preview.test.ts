import type { Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyDocument } from "../../shared/document.ts"
import { documentOfTemplate, templateOf } from "../../shared/templates.ts"
import { launchSummaryOf } from "./preview.ts"

const render = (text: Text) => ("literal" in text ? text.literal : text.key)

const template = (id: string) => {
  const found = templateOf(id)
  if (found === undefined) throw new Error(`no ${id} template`)
  return documentOfTemplate(found, render)
}

describe("launchSummaryOf", () => {
  it("says what an empty agent does: nothing to give, picked at launch, the defaults", () => {
    const summary = launchSummaryOf(emptyDocument())
    assert.deepStrictEqual(summary, {
      from: [],
      typed: [],
      inputs: 0,
      placement: { _tag: "Here" },
      onTarget: false,
      autonomy: "ask",
      model: null,
      effort: null,
      turns: null,
      tools: [],
      effects: "local",
      outputs: 0,
      ready: false,
    })
  })

  it("tells the inputs a target fills from those typed at launch", () => {
    const summary = launchSummaryOf(template("fix-ci"))
    assert.deepStrictEqual(summary.from, ["gitlab.merge_request"])
    assert.deepStrictEqual(summary.typed, [])
    assert.strictEqual(summary.inputs, 3)
    assert.isTrue(summary.onTarget)
    assert.deepStrictEqual(summary.placement, { _tag: "TargetBranch" })
    assert.strictEqual(summary.turns, 60)
    assert.strictEqual(summary.effects, "external")
    assert.isTrue(summary.ready)
    const typed = launchSummaryOf({ ...template("fix-ci"), bindings: [] })
    assert.deepStrictEqual(typed.typed, ["mr", "branch", "failed_jobs"])
    assert.isFalse(typed.onTarget)
  })

  it("names no model while the one typed is empty", () => {
    assert.isNull(launchSummaryOf({ ...emptyDocument(), model: "" }).model)
    assert.strictEqual(launchSummaryOf({ ...emptyDocument(), model: "opus" }).model, "opus")
  })

  it("launches on a workspace when it plugs onto workspaces alone", () => {
    assert.isFalse(
      launchSummaryOf({ ...emptyDocument(), bindings: [{ kind: "workspace" }] }).onTarget,
    )
  })
})
