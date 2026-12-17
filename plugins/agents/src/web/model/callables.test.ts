import { literal, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { callableLabelOf, callablesOf } from "./callables.ts"

describe("callablesOf", () => {
  const callables = callablesOf({
    operations: [{ id: "gitlab.read_merge_request", label: literal("Read the merge request") }],
    tools: [
      { id: "tools.submit_finding", offered: true, label: literal("Submit a finding") },
      { id: "tools.hidden", offered: false, label: literal("Hidden") },
      { id: "tools.nameless", offered: true, label: null },
    ],
  })

  it("lists the operations, then the offered tools that have a label", () => {
    assert.deepStrictEqual(
      callables.map((one) => one.id),
      ["gitlab.read_merge_request", "tools.submit_finding"],
    )
  })

  it("names an id by its label, or by itself when nothing has it", () => {
    const render = (text: Text) => ("literal" in text ? text.literal : "?")
    assert.strictEqual(
      callableLabelOf(callables, "tools.submit_finding", render),
      "Submit a finding",
    )
    assert.strictEqual(callableLabelOf(callables, "tools.gone", render), "tools.gone")
  })
})
