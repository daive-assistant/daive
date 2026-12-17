import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import {
  isTextShape,
  OUTPUT_LIMITS,
  outputIssues,
  outputsOfInputs,
  outputsSize,
  TEXT_OUTPUT_DESCRIPTION,
  textOutputSpec,
} from "./Output.ts"
import { TEXT_OUTPUT } from "./OutputForm.ts"
import type { InputSpec, OutputSpec } from "./Specs.ts"

const report: InputSpec = { name: "title", type: "string", label: literal("Title") }
const rows: InputSpec = {
  name: "rows",
  type: { list: { record: { name: "string", count: "number" } } },
  label: literal("Rows"),
  help: literal("One line per merge request."),
}
const optional: InputSpec = { name: "note", type: "text", label: literal("Note"), required: false }
const defaulted: InputSpec = { name: "depth", type: "number", label: literal(" "), default: 2 }

describe("textOutputSpec", () => {
  it("is one markdown output named text, with a default description", () => {
    const spec = textOutputSpec()
    assert.strictEqual(spec.name, TEXT_OUTPUT)
    assert.strictEqual(spec.type, "markdown")
    assert.strictEqual(spec.description, TEXT_OUTPUT_DESCRIPTION)
    assert.strictEqual(textOutputSpec("  ").description, TEXT_OUTPUT_DESCRIPTION)
    assert.strictEqual(textOutputSpec("A weekly report.").description, "A weekly report.")
    assert.isTrue(isTextShape([spec]))
    assert.isFalse(isTextShape([spec, spec]))
    assert.isFalse(isTextShape([{ ...spec, type: "text" }]))
  })
})

describe("outputsOfInputs", () => {
  it("takes names, types and labels, describes from the help line, keeps written descriptions", () => {
    const kept: ReadonlyArray<OutputSpec> = [
      { name: "title", type: "string", label: literal("x"), description: "The report's title." },
    ]
    const outputs = outputsOfInputs([report, rows, optional, defaulted], kept)
    assert.deepStrictEqual(
      outputs.map((one) => [one.name, one.description, one.required]),
      [
        ["title", "The report's title.", undefined],
        ["rows", "One line per merge request.", undefined],
        ["note", "Note", false],
        // A blank label describes nothing: its name does. A default makes it optional.
        ["depth", "depth", false],
      ],
    )
    assert.deepStrictEqual(outputs[1]?.type, rows.type)
  })
})

describe("outputIssues", () => {
  const codes = (form: Parameters<typeof outputIssues>[0], outputs: ReadonlyArray<OutputSpec>) =>
    outputIssues(form, outputs).map((issue) => `${issue.code}@${issue.at}`)

  it("asks nothing of an action that declares no form", () => {
    assert.deepStrictEqual(codes(undefined, []), [])
  })

  it("wants at least one field of a fields form", () => {
    assert.deepStrictEqual(codes({ form: "fields" }, []), ["core.output.fieldsEmpty@output"])
    assert.deepStrictEqual(codes({ form: "fields" }, outputsOfInputs([report])), [])
  })

  it("wants the one text output of a text form", () => {
    assert.deepStrictEqual(codes({ form: "text" }, [textOutputSpec()]), [])
    assert.deepStrictEqual(codes({ form: "text" }, []), ["core.output.textShape@output"])
    assert.deepStrictEqual(codes({ form: "text" }, outputsOfInputs([report])), [
      "core.output.textShape@output",
    ])
  })
})

describe("outputsSize", () => {
  it("counts the bytes of their JSON, to hold against the limit", () => {
    assert.strictEqual(outputsSize({ text: "é" }), JSON.stringify({ text: "é" }).length + 1)
    assert.isBelow(outputsSize({ text: "short" }), OUTPUT_LIMITS.json)
  })
})
