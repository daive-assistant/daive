import { describe, expect, it } from "vitest"
import {
  fieldsIn,
  type InputSpec,
  literal,
  type OutputSpec,
  type RecordType,
} from "../contracts/index.ts"
import {
  editSpec,
  entriesOf,
  freeName,
  nameProblem,
  printSpecs,
  readSpecs,
  recordOf,
  typedName,
  withType,
} from "./specs.ts"

const input: InputSpec = { name: "size", type: { choice: ["s", "l"] }, label: literal("size") }

describe("names", () => {
  it("writes a name as an input takes it, and says why another cannot be", () => {
    expect(typedName("Été 2026: Rapport")).toBe("ete_2026_rapport")
    expect(nameProblem("", [])).toBe("empty")
    expect(nameProblem("a", ["a"])).toBe("taken")
    expect(nameProblem("daive_run", [])).toBe("reserved")
    expect(nameProblem("choice", [], ["choice"])).toBe("reserved")
    expect(nameProblem("firstName", [])).toBeNull()
    expect(freeName(["field", "field_2"], "field")).toBe("field_3")
  })
})

describe("editing a spec", () => {
  it("keeps the default and the labels its new type still takes", () => {
    const spec: InputSpec = { ...input, default: "s", choiceLabels: { s: literal("Small") } }
    expect(withType(spec, { choice: ["s", "m"] })).toEqual({
      ...spec,
      type: { choice: ["s", "m"] },
    })
    expect(withType(spec, "number")).toEqual({ ...input, type: "number" })
  })

  it("lets a label never changed follow the name", () => {
    expect(editSpec(input, { name: "width" })).toMatchObject({
      name: "width",
      label: literal("width"),
    })
    const labelled = { ...input, label: literal("Its size") }
    expect(editSpec(labelled, { name: "width" }).label).toEqual(literal("Its size"))
  })

  it("writes what is said of an input as its help, of an output as its description", () => {
    expect(editSpec(input, { description: "How big." }).help).toEqual(literal("How big."))
    expect(editSpec({ ...input, help: literal("x") }, { description: "" })).toEqual(input)
    const output: OutputSpec = { ...input, description: "" }
    expect(editSpec(output, { description: "How big.", required: false })).toEqual({
      ...output,
      description: "How big.",
      required: false,
    })
  })
})

describe("the fields of an object", () => {
  const type: RecordType = {
    record: { file: "path", lines: { list: "integer" } },
    required: ["file"],
    about: { lines: { description: "Those it touches." } },
  }
  it("are rows, and an object again", () => {
    expect(recordOf(entriesOf(type))).toEqual(type)
    expect(recordOf(entriesOf({ record: {} }))).toEqual({ record: {} })
    expect(fieldsIn({ list: type })).toBe(5)
  })
})

describe("the JSON written by hand", () => {
  it("reads as it is printed, the same specs", () => {
    const read = readSpecs(printSpecs([input]), "inputs", [input])
    expect(read._tag === "Specs" && read.specs[0]).toBe(input)
  })

  it("tells each problem at its line", () => {
    const problems = (text: string) => {
      const read = readSpecs(text, "inputs", [])
      return read._tag === "Specs"
        ? []
        : read.problems.map(({ line, issue }) => [line, issue.code.replace("core.schema.", "")])
    }
    expect(problems("{\n  oops")).toEqual([[2, "notJson"]])
    expect(problems('{"type": "object",\n"type": "object"}')).toEqual([[2, "twice"]])
    expect(
      problems(
        '{\n  "type": "object",\n  "properties": {\n    "a": {\n      "type": "number",\n      "minimum": 1\n    }\n  }\n}',
      ),
    ).toEqual([[6, "keyword"]])
  })
})
