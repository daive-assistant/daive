import type { VariableEntry } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { filterEntries, toApprove } from "./list.ts"

const entry = (name: string, more: Partial<VariableEntry> = {}): VariableEntry => ({
  name,
  document: { version: 1, name, description: "Who reviews", type: "string", value: "ada" },
  issues: [],
  digest: name,
  file: `/variables/${name}.json`,
  approved: true,
  approvedValue: "ada",
  ...more,
})

describe("the list of the variables", () => {
  it("finds one by its name, its description or its value, one that does not read by its name", () => {
    const all = [entry("devs"), entry("broken", { document: null })]
    const names = (query: string) => filterEntries(all, query).map((one) => one.name)
    assert.deepStrictEqual(names(""), ["devs", "broken"])
    assert.deepStrictEqual(names("ADA reviews"), ["devs"])
    assert.deepStrictEqual(names("brok"), ["broken"])
  })

  it("waits for my yes only when it can be used", () => {
    assert.isFalse(toApprove(entry("devs")))
    assert.isTrue(toApprove(entry("devs", { approved: false })))
    assert.isFalse(toApprove(entry("devs", { approved: false, document: null })))
  })
})
