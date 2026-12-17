import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { scriptFileIssues } from "./issues.ts"
import type { ScriptFile } from "./script.ts"

const file: ScriptFile = {
  version: 1,
  description: "Counts the TODOs.",
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "read",
}

const output = (name: string, type: ScriptFile["outputs"][number]["type"]) => ({
  name,
  type,
  label: literal(name),
  description: name,
})

const codesAt = (name: string, script: ScriptFile) =>
  scriptFileIssues(name, script).map((issue) => `${issue.at}: ${issue.code}`)

describe("scriptFileIssues", () => {
  it("finds nothing in a script well written", () => {
    assert.deepStrictEqual(codesAt("count-todos", file), [])
  })

  it("puts a bad name and an empty description on their fields", () => {
    assert.deepStrictEqual(codesAt("Count todos", { ...file, description: "  " }), [
      "name: scripts.issue.nameInvalid",
      "description: scripts.issue.descriptionEmpty",
    ])
  })

  it("refuses an output of files, on its type", () => {
    assert.deepStrictEqual(
      codesAt("x", {
        ...file,
        outputs: [
          output("count", "number"),
          output("report", "file"),
          output("all", { list: "file" }),
        ],
      }),
      ["outputs.1.type: scripts.issue.outputFile", "outputs.2.type: scripts.issue.outputFile"],
    )
  })

  it("leaves what the core checks of every action to the core", () => {
    // Names and duplicates are `launchableIssues`': not said twice.
    assert.deepStrictEqual(
      codesAt("x", {
        ...file,
        inputs: [
          { name: "iid", type: "number", label: literal("iid") },
          { name: "iid", type: "number", label: literal("iid") },
        ],
        outputs: [output("count", "number"), output("count", "number")],
      }),
      [],
    )
  })
})
