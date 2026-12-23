import { literal, type OperationInfo } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { ALL, byPlugin, countsOf, type FunctionsFilter, filterFunctions } from "./list.ts"

const fn = (id: string, more: Partial<OperationInfo> = {}): OperationInfo => ({
  id,
  plugin: id.split(".")[0] ?? "",
  kind: "acme.ticket",
  label: literal(id),
  description: "",
  inputs: [],
  outputs: [],
  effect: "read",
  confirm: false,
  trust: "own",
  ...more,
})

const functions = byPlugin(
  [
    fn("zeta.find"),
    fn("acme.read", {
      outputs: [{ name: "due_date", type: "date", label: literal("Due"), description: "" }],
    }),
    fn("acme.close", {
      effect: "write",
      confirm: true,
      inputs: [{ name: "reason", type: "string", label: literal("Why") }],
    }),
  ],
  (plugin) => plugin,
)

const kept = (filter: Partial<FunctionsFilter>) =>
  filterFunctions(functions, { query: "", from: ALL, does: ALL, ...filter }, () => "Words").map(
    (one) => one.id,
  )

describe("the list of the functions", () => {
  it("puts each plugin's together, in the order the plugin gives", () => {
    assert.deepStrictEqual(kept({}), ["acme.read", "acme.close", "zeta.find"])
    assert.deepStrictEqual(
      [...countsOf(functions)],
      [
        ["acme", 2],
        ["zeta", 1],
      ],
    )
  })

  it("finds one by its name, its inputs and its outputs, every word asked", () => {
    assert.deepStrictEqual(kept({ query: "DUE_date" }), ["acme.read"])
    assert.deepStrictEqual(kept({ query: "close reason" }), ["acme.close"])
    assert.deepStrictEqual(kept({ query: "words zeta" }), ["zeta.find"])
    assert.deepStrictEqual(kept({ query: "close due_date" }), [])
  })

  it("keeps a plugin's, and what reads or writes", () => {
    assert.deepStrictEqual(kept({ from: "zeta" }), ["zeta.find"])
    assert.deepStrictEqual(kept({ does: "write" }), ["acme.close"])
    assert.deepStrictEqual(kept({ from: "zeta", does: "write" }), [])
  })
})
