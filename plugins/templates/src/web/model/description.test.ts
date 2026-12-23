import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { scriptInputs } from "../../shared/issues.ts"
import type { TemplateFile } from "../../shared/template.ts"
import {
  describedText,
  firstSample,
  freeName,
  mappedData,
  offeredName,
  typedText,
} from "./description.ts"

const FILE: TemplateFile = {
  version: 1,
  label: "A",
  description: "",
  inputs: [
    { name: "since", type: "string", label: literal("Since") },
    { name: "team", type: "string", label: literal("Team") },
  ],
  data: { script: "read" },
}
const SCRIPT = {
  name: "read",
  inputs: [
    { name: "since", type: "string" as const, label: literal("Since") },
    { name: "group", type: "string" as const, label: literal("Group") },
  ],
}

describe("describedText", () => {
  it("changes what it is told to and keeps the rest, unknown fields included", () => {
    const text = JSON.stringify({ ...FILE, extra: 1 })
    assert.deepStrictEqual(JSON.parse(describedText(text, { label: "B" }) ?? ""), {
      ...FILE,
      label: "B",
      extra: 1,
    })
    assert.isUndefined(JSON.parse(describedText(text, { data: null }) ?? "").data)
  })

  it("says so when the text does not read", () => {
    assert.isNull(describedText("{", { label: "B" }))
    assert.isNull(describedText("[]", { label: "B" }))
  })
})

describe("typedText", () => {
  it("changes the type of one input and keeps the rest", () => {
    const text = JSON.stringify({ ...FILE, extra: 1 })
    const next = JSON.parse(typedText(text, "inputs", 1, { choice: ["core"] }) ?? "")
    assert.deepStrictEqual(next, {
      ...FILE,
      inputs: [FILE.inputs[0], { ...FILE.inputs[1], type: { choice: ["core"] } }],
      extra: 1,
    })
    assert.isNull(typedText(text, "outputs", 0, "string"))
    assert.isNull(typedText(text, "inputs", 2, "string"))
    assert.isNull(typedText("{", "inputs", 0, "string"))
  })
})

describe("a script's inputs", () => {
  it("take the template's of the same name until one is mapped", () => {
    assert.deepStrictEqual(scriptInputs(FILE, SCRIPT, { since: "7 days", team: "core" }), {
      since: "7 days",
    })
    const data = mappedData(FILE, SCRIPT, "group", "team")
    assert.deepStrictEqual(data, { script: "read", inputs: { since: "since", group: "team" } })
    const mapped: TemplateFile = data === undefined ? FILE : { ...FILE, data }
    assert.deepStrictEqual(scriptInputs(mapped, SCRIPT, { since: "7 days", team: "core" }), {
      since: "7 days",
      group: "core",
    })
    assert.deepStrictEqual(mappedData(mapped, SCRIPT, "since", null)?.inputs, { group: "team" })
  })
})

describe("offeredName", () => {
  it("is free, whatever the title", () => {
    assert.strictEqual(offeredName("Mes numéros !", new Set()), "mes-numeros")
    assert.strictEqual(offeredName("…", new Set(["view"])), "view-2")
    assert.strictEqual(freeName("a", new Set(["a", "a-2"])), "a-3")
  })
})

describe("firstSample", () => {
  it("is the one that says the most", () => {
    assert.isNull(firstSample([]))
    assert.strictEqual(
      firstSample([
        { name: "empty", sample: { data: {} } },
        { name: "sprint", sample: { data: { all: [1, 2] } } },
      ]),
      "sprint",
    )
  })
})
