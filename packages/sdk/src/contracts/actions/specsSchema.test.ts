import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import type { Value } from "../values/Value.ts"
import { textOutputSpec } from "./Output.ts"
import type { InputSpec, OutputSpec } from "./Specs.ts"
import {
  bindingsFollowing,
  nameChanges,
  pathChanges,
  placementFollowing,
  schemaOfSpecs,
  specsOfSchema,
} from "./specsSchema.ts"

const INPUTS: ReadonlyArray<InputSpec> = [
  {
    name: "title",
    type: "string",
    label: { literal: "Title" },
    help: { literal: "In a few words." },
  },
  { name: "tries", type: "integer", label: { literal: "tries" }, required: false, default: 3 },
  {
    name: "size",
    type: { choice: ["s", "l"] },
    label: { key: "demo.size", params: { n: 1 } },
    help: { key: "demo.size.help" },
    choiceLabels: { s: { literal: "Small" } },
    more: true,
  },
  { name: "note", type: "string", label: { literal: "" }, multiline: true },
  {
    name: "people",
    type: { list: { record: { name: "string", tags: { list: "string" } }, required: ["name"] } },
    label: { literal: "People" },
    default: [{ name: "Ada" }],
  },
]

const OUTPUTS: ReadonlyArray<OutputSpec> = [
  {
    name: "report",
    type: "markdown",
    label: { literal: "Report" },
    description: "What was found.",
    trust: "team",
  },
  { name: "count", type: "number", label: { literal: "Count" }, description: "", required: false },
  textOutputSpec(),
]

describe("the JSON Schema of all inputs or outputs", () => {
  it("says every spec, and reads each back", () => {
    assert.deepStrictEqual(specsOfSchema(schemaOfSpecs(INPUTS), "inputs"), {
      _tag: "Specs",
      specs: INPUTS,
    })
    assert.deepStrictEqual(specsOfSchema(schemaOfSpecs(OUTPUTS), "outputs"), {
      _tag: "Specs",
      specs: OUTPUTS,
    })
  })

  it("writes a plain schema", () => {
    assert.deepStrictEqual(schemaOfSpecs(INPUTS.slice(0, 2)), {
      type: "object",
      properties: {
        title: { type: "string", title: "Title", description: "In a few words." },
        tries: { type: "integer", default: 3 },
      },
      required: ["title"],
    })
  })

  it("gives back the very spec that did not change", () => {
    const written: InputSpec = { ...(INPUTS[0] as InputSpec), required: true }
    const schema = schemaOfSpecs([written, ...INPUTS.slice(1, 2)])
    const read = specsOfSchema(schema, "inputs", [written])
    if (read._tag !== "Specs") return assert.fail("problems")
    assert.strictEqual(read.specs[0], written)
  })

  it("lets $schema through, and tells what it does not read", () => {
    const read = (json: Value) => {
      const found = specsOfSchema(json, "inputs")
      return found._tag === "Specs"
        ? found.specs.length
        : found.problems.map((one) => [one.code.replace("core.schema.", ""), one.at])
    }
    assert.strictEqual(read({ $schema: "x", type: "object", properties: {} }), 0)
    assert.deepStrictEqual(read({ type: "string" }), [["root", undefined]])
    assert.deepStrictEqual(
      read({
        type: "object",
        title: "Inputs",
        properties: {
          Name: { type: "string" },
          a: { type: "string", "x-daive-more": "yes", "x-daive-trust": "own", title: 1 },
        },
        required: ["b"],
      }),
      [
        ["keyword", "title"],
        ["requiredUnknown", "required.0"],
        ["inputName", "properties.Name"],
        ["keyword", "properties.a.x-daive-trust"],
        ["text", "properties.a.title"],
        ["extension", "properties.a.x-daive-more"],
      ],
    )
  })
})

describe("nameChanges", () => {
  const spec = (name: string, type: InputSpec["type"]): InputSpec => ({
    name,
    type,
    label: literal(name),
  })
  /** Inputs told apart by their type alone. */
  const TYPES: ReadonlyArray<InputSpec["type"]> = ["string", "number", "boolean"]
  const names = (...all: ReadonlyArray<string>) =>
    all.map((name, index) => spec(name, TYPES[index] ?? "text"))
  it("follows a name that changed in its place, and tells the ones gone", () => {
    assert.deepStrictEqual(nameChanges(names("a", "b"), names("a", "c")), {
      renamed: [{ from: "b", to: "c" }],
      removed: [],
    })
    assert.deepStrictEqual(nameChanges(names("a", "b"), names("b")), {
      renamed: [],
      removed: ["a"],
    })
  })

  it("follows one renamed beside one added, wherever they are", () => {
    assert.deepStrictEqual(
      nameChanges([spec("branch", "branch")], [spec("note", "text"), spec("source", "branch")]),
      { renamed: [{ from: "branch", to: "source" }], removed: [] },
    )
  })

  it("never takes another for the one gone, in its place or not", () => {
    assert.deepStrictEqual(nameChanges([spec("branch", "branch")], [spec("note", "text")]), {
      renamed: [],
      removed: ["branch"],
    })
    // Two that say the same: which is which is not known.
    assert.deepStrictEqual(
      nameChanges([spec("a", "string")], [spec("b", "string"), spec("c", "string")]),
      { renamed: [], removed: ["a"] },
    )
    assert.deepStrictEqual(
      nameChanges([spec("a", "string"), spec("b", "string")], [spec("c", "string")]),
      { renamed: [], removed: ["a", "b"] },
    )
  })

  it("does not mind their order", () => {
    assert.deepStrictEqual(nameChanges(names("a", "b"), names("b", "a")), {
      renamed: [],
      removed: [],
    })
  })
})

describe("what follows a name", () => {
  const changes = { renamed: [{ from: "branch", to: "source" }], removed: ["note"] }

  it("is a binding, which goes with the input it filled", () => {
    const from = { from: "target", field: "title" } as const
    assert.deepStrictEqual(
      bindingsFollowing([{ kind: "*", inputs: { branch: from, note: from } }], changes),
      [{ kind: "*", inputs: { source: from } }],
    )
  })

  it("is what a placement is named after, the branch of the target apart", () => {
    assert.deepStrictEqual(
      placementFollowing({ _tag: "Isolated", name: "branch", branch: "target" }, changes),
      { _tag: "Isolated", name: "source", branch: "target" },
    )
    assert.isUndefined(placementFollowing(undefined, changes))
  })

  it("is the path to a field of an object, at any depth", () => {
    const spec = (name: string, type: InputSpec["type"]): InputSpec => ({
      name,
      type,
      label: literal(name),
    })
    assert.deepStrictEqual(
      pathChanges(
        [spec("person", { record: { home: { record: { city: "string" } }, age: "number" } })],
        [spec("person", { record: { home: { record: { town: "string" } }, age: "number" } })],
      ),
      [{ from: "person.home.city", to: "person.home.town" }],
    )
    const home = { record: { city: "string" } } as const
    assert.deepStrictEqual(
      pathChanges(
        [spec("person", { record: { home, age: "number" } }), spec("note", "text")],
        [spec("person", { record: { address: home, age: "number" } }), spec("say", "text")],
      ),
      [
        { from: "note", to: "say" },
        { from: "person.home", to: "person.address" },
      ],
    )
  })
})
