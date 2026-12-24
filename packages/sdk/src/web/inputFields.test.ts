import { describe, expect, it } from "vitest"
import { type InputSpec, literal } from "../contracts/index.ts"
import { inputFieldsOf } from "./inputFields.ts"

const specs: ReadonlyArray<InputSpec> = [
  { name: "mr", type: { target: "forge.merge_request" }, label: literal("Merge request") },
  { name: "branch", type: "branch", label: literal("Branch"), help: literal("Where it works") },
  { name: "note", type: "text", label: literal("Note"), required: false },
  { name: "goal", type: "string", label: literal("Goal"), multiline: true },
  { name: "link", type: "url", label: literal("Link") },
  { name: "body", type: "markdown", label: literal("Body") },
  { name: "rounds", type: "number", label: literal("Rounds") },
  {
    name: "size",
    type: { choice: ["s", "l"] },
    label: literal("Size"),
    choiceLabels: { s: literal("Small") },
  },
  { name: "threads", type: { list: "string" }, label: literal("Threads") },
  { name: "tags", type: { list: "branch" }, label: literal("Tags"), required: false },
  { name: "picks", type: { list: { choice: ["a", "b"] } }, label: literal("Picks") },
  { name: "issues", type: { list: { target: "schemas.issue" } }, label: literal("Issues") },
  { name: "attachment", type: "file", label: literal("File") },
  { name: "found", type: { record: { file: "path" } }, label: literal("Found") },
  { name: "many", type: { list: { record: { file: "path" } } }, label: literal("Many") },
  { name: "deep", type: "boolean", label: literal("Deep"), required: false },
]

describe("inputFieldsOf", () => {
  const fields = inputFieldsOf(specs)
  const byName = (name: string) => fields.find((one) => one.name === name)

  it("gives a control to every input but a file", () => {
    expect(fields.map((one) => one.name)).toEqual([
      "mr",
      "branch",
      "note",
      "goal",
      "link",
      "body",
      "rounds",
      "size",
      "threads",
      "tags",
      "picks",
      "issues",
      "found",
      "many",
      "deep",
    ])
  })

  it("draws each type with its control, its label, help and whether it is required", () => {
    expect(byName("mr")).toMatchObject({
      kind: "relation",
      of: "forge.merge_request",
      many: false,
      required: true,
    })
    expect(byName("issues")).toMatchObject({ kind: "relation", of: "schemas.issue", many: true })
    expect(byName("branch")).toEqual({
      name: "branch",
      label: literal("Branch"),
      help: literal("Where it works"),
      required: true,
      kind: "branch",
    })
    expect(byName("note")).toMatchObject({ kind: "multiline", required: false })
    expect(byName("goal")).toMatchObject({ kind: "multiline" })
    expect(byName("link")).toMatchObject({ kind: "url" })
    expect(byName("body")).toMatchObject({ kind: "markdown" })
    expect(byName("rounds")).toMatchObject({ kind: "number" })
    expect(byName("deep")).toMatchObject({ kind: "toggle", required: false })
  })

  it("offers a choice by its labels, a list of choices as a checklist, a list as chips", () => {
    expect(byName("size")).toMatchObject({
      kind: "select",
      options: [
        { value: "s", label: literal("Small") },
        { value: "l", label: literal("l") },
      ],
    })
    expect(byName("picks")).toMatchObject({ kind: "pick", many: true })
    expect(byName("threads")).toMatchObject({ kind: "list", item: "text" })
    expect(byName("tags")).toMatchObject({ kind: "list", item: "branch", required: false })
  })

  it("says nothing of where a value comes from: that is the caller's", () => {
    for (const field of fields) {
      expect(field).not.toHaveProperty("source")
      expect(field).not.toHaveProperty("group")
      expect(field).not.toHaveProperty("missing")
    }
  })

  it("draws an object by its fields, and a list by its items", () => {
    const [people] = inputFieldsOf([
      {
        name: "people",
        type: {
          list: {
            record: {
              name: "string",
              tries: { list: "integer" },
              address: { record: { city: "string" } },
              on: { target: "forge.issue" },
              anything: { record: {} },
            },
            required: ["name"],
            about: { name: { label: "Name", description: "As it is signed." } },
          },
          item: { label: "Person" },
        },
        label: literal("People"),
      },
    ])
    expect(people).toEqual({
      kind: "array",
      name: "people",
      label: literal("People"),
      required: true,
      item: {
        kind: "object",
        name: "item",
        label: literal("Person"),
        required: true,
        fields: [
          {
            kind: "text",
            name: "name",
            label: literal("Name"),
            help: literal("As it is signed."),
            required: true,
          },
          {
            kind: "array",
            name: "tries",
            label: literal("tries"),
            required: false,
            item: { kind: "number", step: 1, name: "item", label: undefined, required: true },
          },
          {
            kind: "object",
            name: "address",
            label: literal("address"),
            required: false,
            fields: [{ kind: "text", name: "city", label: literal("city"), required: false }],
          },
          {
            kind: "relation",
            of: "forge.issue",
            many: false,
            name: "on",
            label: literal("on"),
            required: false,
          },
          { kind: "json", name: "anything", label: literal("anything"), required: false },
        ],
      },
    })
  })
})
