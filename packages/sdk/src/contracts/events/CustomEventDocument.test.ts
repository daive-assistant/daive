import { assert, describe, it } from "@effect/vitest"
import { Result } from "effect"
import {
  type CustomEventDocument,
  customEventFileText,
  customEventIssues,
  customEventKindOf,
  eventInputIssues,
  eventInputSpecs,
  eventInputWords,
  readCustomEventFile,
} from "./CustomEventDocument.ts"
import type { EventKind } from "./Event.ts"

const BUILD: CustomEventDocument = {
  version: 1,
  name: "build_finished",
  label: "Build finished",
  description: "A build ended.",
  data: {
    record: { branch: "string", status: { choice: ["passed", "failed"] }, failures: "integer" },
    required: ["branch", "status"],
    about: { branch: { label: "Branch", description: "The branch built." } },
  },
}

const kind = customEventKindOf(BUILD) as EventKind

const at = (inputs: Parameters<typeof eventInputIssues>[1]) =>
  eventInputIssues(kind, inputs).map((one) => one.at)

describe("an event of mine", () => {
  it("reads back from its file as it was written, its data a JSON Schema", () => {
    const text = customEventFileText(BUILD)
    assert.deepInclude(JSON.parse(text).data, { type: "object" })
    const read = readCustomEventFile(text)
    assert(Result.isSuccess(read))
    assert.deepStrictEqual(read.success, BUILD)
  })

  it("has a name in lower case, a label, and data that is an object without files", () => {
    assert.deepStrictEqual(customEventIssues(BUILD), [])
    const places = (more: Partial<CustomEventDocument>) =>
      customEventIssues({ ...BUILD, ...more }).map((one) => one.at)
    assert.deepStrictEqual(places({ name: "Build finished" }), ["name"])
    assert.deepStrictEqual(places({ label: " " }), ["label"])
    assert.deepStrictEqual(places({ data: { list: "string" } }), ["data"])
  })

  it("is a kind of event of mine, never one of Daive's or a plugin's", () => {
    assert.deepInclude(kind, { name: "custom.build_finished", owner: "custom" })
    // Whatever it is named, its name stays under `custom.`.
    assert.strictEqual(customEventKindOf({ ...BUILD, name: "core" })?.name, "custom.core")
    assert.isNull(customEventKindOf({ ...BUILD, data: "string" }))
  })
})

describe("what is recorded of it", () => {
  it("is exactly its fields", () => {
    assert.deepStrictEqual(at({ branch: "main", status: "passed" }), [])
    assert.deepStrictEqual(at({ branch: "main", status: "passed", failures: 2 }), [])
    assert.sameMembers(at({ branch: 3, other: true }) as Array<string>, [
      "branch",
      "status",
      "other",
    ])
  })

  it("says each problem at its field, in words", () => {
    const words = eventInputWords(eventInputIssues(kind, { status: "passed", othr: 1 }))
    assert.match(words, /branch: /)
    assert.match(words, /othr: .*branch, status, failures/)
  })

  it("is asked for as inputs are", () => {
    assert.deepStrictEqual(
      eventInputSpecs(kind).map((one) => [one.name, one.required, one.label]),
      [
        ["branch", true, { literal: "Branch" }],
        ["status", true, { literal: "status" }],
        ["failures", false, { literal: "failures" }],
      ],
    )
  })
})
