import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { scriptFileIssues, writesIssues } from "./issues.ts"
import { emptyScriptFile, type ScriptFile } from "./script.ts"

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

describe("writesIssues", () => {
  const functions = [
    { id: "gitlab.get_pipeline", effect: "read" },
    { id: "gitlab.add_labels", effect: "write" },
  ] as const

  it("finds nothing in a script that declares none, or functions that write", () => {
    assert.deepStrictEqual(writesIssues({}, functions), [])
    assert.deepStrictEqual(writesIssues({ writes: ["gitlab.add_labels"] }, functions), [])
  })

  it("says which name is no function, and which function only reads, on its place", () => {
    assert.deepStrictEqual(
      writesIssues(
        { writes: ["gitlab.add_labels", "gitlab.add_label", "gitlab.get_pipeline"] },
        functions,
      ),
      [
        {
          code: "scripts.issue.writeUnknown",
          params: { id: "gitlab.add_label" },
          at: "writes.1",
        },
        {
          code: "scripts.issue.writeReads",
          params: { id: "gitlab.get_pipeline" },
          at: "writes.2",
        },
      ],
    )
  })

  it("leaves a request with a secret to the vault, and says how one is written", () => {
    const request = "POST https://api.acme.com/deploys"
    assert.deepStrictEqual(writesIssues({ writes: [request] }, functions), [])
    const file = { ...emptyScriptFile(), description: "Deploys." }
    const codes = (more: Partial<typeof file>) =>
      scriptFileIssues("deploy", { ...file, ...more }).map((one) => [one.code, one.at])
    assert.deepStrictEqual(codes({ secrets: ["ACME_TOKEN"], writes: [request] }), [])
    assert.deepStrictEqual(codes({ writes: [request] }), [
      ["scripts.issue.writeNoSecret", "writes.0"],
    ])
    assert.deepStrictEqual(codes({ secrets: ["acme"], writes: ["POST /deploys"] }), [
      ["scripts.issue.secretName", "secrets.0"],
      ["scripts.issue.writeCall", "writes.0"],
    ])
  })
})
