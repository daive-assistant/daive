import { literal, type OutputSpec } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { outputsOfReturned } from "./output.ts"

const output = (name: string, type: OutputSpec["type"], required?: boolean): OutputSpec => ({
  name,
  type,
  label: literal(name),
  description: name,
  ...(required === undefined ? {} : { required }),
})

const outputs: ReadonlyArray<OutputSpec> = [
  output("count", "number"),
  output("ok", "boolean", false),
  output("tags", { list: "string" }, false),
  output("mr", { target: "gitlab.merge_request" }, false),
]

describe("outputsOfReturned", () => {
  it("reads the declared outputs of the returned object and leaves its other keys", () => {
    assert.deepStrictEqual(
      outputsOfReturned(
        { count: 4, tags: ["a"], mr: "team/api!42", detail: { deep: true } },
        outputs,
      ),
      { _tag: "Parsed", values: { count: 4, tags: ["a"] }, unparsed: { mr: "team/api!42" } },
    )
  })

  it("takes a target output given as a ref", () => {
    const ref = { kind: "gitlab.merge_request", id: "1", label: "team/api!1" }
    assert.deepStrictEqual(outputsOfReturned({ count: 1, mr: ref }, outputs), {
      _tag: "Parsed",
      values: { count: 1, mr: ref },
      unparsed: {},
    })
  })

  it("lets a target inside a list or an object be named by a text", () => {
    const found = output("found", {
      list: { record: { mr: { target: "gitlab.merge_request" }, line: "integer" } },
    })
    const value = [{ mr: "team/api!42", line: 3 }]
    assert.deepStrictEqual(outputsOfReturned({ found: value }, [found]), {
      _tag: "Parsed",
      values: { found: value },
      unparsed: {},
    })
    const wrong = outputsOfReturned({ found: [{ mr: 42 }] }, [found])
    assert.strictEqual(wrong._tag, "Invalid")
  })

  it("reads null as absent", () => {
    assert.deepStrictEqual(outputsOfReturned({ count: 1, ok: null }, outputs), {
      _tag: "Parsed",
      values: { count: 1 },
      unparsed: {},
    })
    const missing = outputsOfReturned({ count: null }, outputs)
    assert.strictEqual(
      missing._tag === "Invalid" ? missing.issue.code : null,
      "scripts.output.missing",
    )
  })

  it("misses a required output when the value is not an object", () => {
    for (const value of [null, undefined, 3, "text", [1, 2]]) {
      const parsed = outputsOfReturned(value, outputs)
      assert.deepStrictEqual(
        parsed._tag === "Invalid" ? parsed.issue : null,
        { code: "scripts.output.missing", params: { name: "count" }, at: "count" },
        String(value),
      )
    }
  })

  it("is happy with any value when nothing is declared", () => {
    for (const value of [null, 3, [1], { any: "thing" }]) {
      assert.deepStrictEqual(outputsOfReturned(value, []), {
        _tag: "Parsed",
        values: {},
        unparsed: {},
      })
    }
  })

  it("fails on a wrong value, with the value's issue inside", () => {
    for (const value of [{ count: "2" }, { count: 1, tags: "a" }]) {
      const parsed = outputsOfReturned(value, outputs)
      assert.strictEqual(parsed._tag, "Invalid")
      if (parsed._tag !== "Invalid") return
      assert.strictEqual(parsed.issue.code, "scripts.output.invalid")
    }
    const parsed = outputsOfReturned({ count: "many" }, outputs)
    if (parsed._tag !== "Invalid") return assert.fail("not invalid")
    assert.strictEqual(parsed.issue.at, "count")
    assert.deepStrictEqual(parsed.issue.params?.reason, { key: "core.value.notNumber" })
  })
})
