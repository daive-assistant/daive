import { type InputSpec, literal, valueIssues } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { exampleTargetOf } from "../../shared/example.ts"
import { emptyScriptFile, type ScriptFile } from "../../shared/script.ts"
import { exampleInputsOf, testInputsOf, withExample } from "./example.ts"

const input = (
  name: string,
  type: InputSpec["type"],
  more: Partial<InputSpec> = {},
): InputSpec => ({ name, type, label: literal(name), ...more })

const fileOf = (patch: Partial<ScriptFile>): ScriptFile => ({ ...emptyScriptFile(), ...patch })

const INPUTS = [
  input("title", "string"),
  input("size", { choice: ["small", "large"] }),
  input("count", "integer", { default: 3 }),
  input("rows", { list: { record: { id: "string", done: "boolean" }, required: ["id", "done"] } }),
  input("mr", { target: "gitlab.merge_request" }),
  input("log", "file"),
]

describe("the example data of a script", () => {
  it("is made up from the types: each value fits, a default is kept, a file has none", () => {
    const example = exampleInputsOf(fileOf({ inputs: INPUTS }))
    assert.deepStrictEqual(Object.keys(example), ["title", "size", "count", "rows", "mr"])
    for (const one of INPUTS) {
      const value = example[one.name]
      if (value !== undefined) assert.deepStrictEqual(valueIssues(one.type, value), [], one.name)
    }
    assert.strictEqual(example.count, 3)
    assert.deepStrictEqual(example.mr, {
      kind: "gitlab.merge_request",
      id: "example",
      label: "example",
    })
  })

  it("takes the values kept, but one that no longer fits its input or names none", () => {
    const file = fileOf({ inputs: INPUTS, example: { title: "Fix it", size: "huge", gone: 1 } })
    const example = exampleInputsOf(file)
    assert.strictEqual(example.title, "Fix it")
    assert.strictEqual(example.size, "small")
    assert.notProperty(example, "gone")
  })

  it("keeps what I write, and forgets what I clear", () => {
    const file = fileOf({ inputs: INPUTS })
    const kept = withExample(withExample(file, "title", "Fix it"), "count", 7)
    assert.deepStrictEqual(kept.example, { title: "Fix it", count: 7 })
    const one = withExample(kept, "count", null)
    assert.deepStrictEqual(one.example, { title: "Fix it" })
    assert.notProperty(withExample(one, "title", null), "example")
  })
})

describe("what a test starts with", () => {
  it("is the example, but what the launch fills by itself", () => {
    const inputs = [
      input("title", "string"),
      input("count", "integer", { default: 3 }),
      input("where", "path"),
    ]
    const bindings = [
      { kind: "workspace", inputs: { where: { from: "workspace", field: "path" } } },
    ] as const
    assert.deepStrictEqual(testInputsOf(fileOf({ inputs, bindings })), { title: "title" })
    // Mine wins over the workspace's.
    assert.deepStrictEqual(testInputsOf(fileOf({ inputs, bindings, example: { where: "/tmp" } })), {
      title: "title",
      where: "/tmp",
    })
  })

  it("gives what the target would have filled, when the target is made up", () => {
    const file = fileOf({
      inputs: [input("title", "string")],
      bindings: [{ kind: "acme.issue", inputs: { title: { from: "target", field: "title" } } }],
    })
    assert.deepStrictEqual(exampleTargetOf(file), {
      kind: "acme.issue",
      id: "example",
      label: "example",
    })
    assert.deepStrictEqual(testInputsOf(file), { title: "title" })
    assert.isNull(exampleTargetOf(fileOf({})))
    assert.isNull(exampleTargetOf(fileOf({ bindings: [{ kind: "workspace" }] })))
  })
})
