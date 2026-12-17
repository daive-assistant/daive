import type { PlannedInput, Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyDocument } from "../../shared/document.ts"
import { documentOfTemplate, templateOf } from "../../shared/templates.ts"
import { launchSummaryOf, readPartsOf, segmentsOf } from "./preview.ts"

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

describe("segmentsOf", () => {
  it("cuts the instructions at their placeholders, spaces inside or not", () => {
    assert.deepStrictEqual(segmentsOf("Fix {{ mr }} on {{branch}}."), [
      { text: "Fix " },
      { input: "mr" },
      { text: " on " },
      { input: "branch" },
      { text: "." },
    ])
    assert.deepStrictEqual(segmentsOf("{{ mr }}"), [{ input: "mr" }])
    assert.deepStrictEqual(segmentsOf("No placeholder"), [{ text: "No placeholder" }])
    assert.deepStrictEqual(segmentsOf(""), [])
  })
})

describe("readPartsOf", () => {
  const planned = (
    name: string,
    value: PlannedInput["value"],
    trust: PlannedInput["trust"],
    state: PlannedInput["state"] = value === null ? "missing" : "ready",
  ) => ({ name, value, trust, state })

  it("puts the launch's values in what Claude reads, with who wrote each", () => {
    const parts = readPartsOf("Fix {{ mr }} with {{ jobs }} on {{ who }}", [
      planned("mr", "team/api!42", "own"),
      planned("jobs", "lint failed", "outside"),
      planned("who", null, "own"),
    ])
    assert.deepStrictEqual(parts, [
      { text: "Fix " },
      { name: "mr", value: "team/api!42", trust: "own" },
      { text: " with " },
      { name: "jobs", value: "lint failed", trust: "outside" },
      { text: " on " },
      { missing: "who" },
    ])
  })

  it("keeps the placeholder of a value still read, left empty, not of its type or unknown", () => {
    const parts = readPartsOf("{{ a }} {{ b }} {{ c }} {{ d }}", [
      planned("a", "x", "outside", "reading"),
      planned("b", "", "own", "empty"),
      planned("c", "nope", "own", "invalid"),
    ])
    assert.deepStrictEqual(
      parts.filter((part) => !("text" in part)),
      [{ missing: "a" }, { missing: "b" }, { missing: "c" }, { missing: "d" }],
    )
  })

  it("reads a list as Claude gets it, one item a line", () => {
    const [part] = readPartsOf("{{ threads }}", [planned("threads", ["one", "two"], "outside")])
    assert.deepStrictEqual(part, { name: "threads", value: "- one\n- two", trust: "outside" })
  })
})
