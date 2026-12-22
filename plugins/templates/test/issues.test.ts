import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { dataIssues } from "../src/shared/issues.ts"

describe("the script a template takes its data from", () => {
  const file = {
    version: 1,
    label: "A view",
    description: "Shows a thing.",
    inputs: [],
    data: { script: "read" },
  } as const
  const script = { name: "read", inputs: [], outputs: [], issues: [], writes: [] }

  it("is one that only reads: Claude opens a view without a card", () => {
    assert.deepStrictEqual(dataIssues(file, [script], null), [])
    const writes = [{ function: "x.post", label: literal("Post") }]
    assert.lengthOf(dataIssues(file, [{ ...script, writes }], null), 1)
  })

  it("gives what a Markdown template reads: the rest is told once, with the folder", () => {
    const outputs = [
      { name: "all", type: "string", label: literal("All"), description: "" },
    ] as const
    const text = "{{ data.all }} {{ data.no }} {{ inputs.no }}"
    assert.deepStrictEqual(
      dataIssues(file, [{ ...script, outputs }], text).map((one) => [one.code, one.at]),
      [["templates.markdown.unknownRef", "src/index.md:1:16"]],
    )
  })
})
