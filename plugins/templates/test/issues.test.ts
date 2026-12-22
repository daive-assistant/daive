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
  const script = { name: "read", inputs: [], issues: [], writes: [] }

  it("is one that only reads: Claude opens a view without a card", () => {
    assert.deepStrictEqual(dataIssues(file, [script]), [])
    const writes = [{ function: "x.post", label: literal("Post") }]
    assert.lengthOf(dataIssues(file, [{ ...script, writes }]), 1)
  })
})
