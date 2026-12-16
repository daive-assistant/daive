import { describe, expect, it } from "vitest"
import { literal, type OutputSpec } from "../contracts/index.ts"
import {
  jsonOfOutput,
  markdownOfOutput,
  markdownOfValue,
  outputFileNameOf,
  sampleOutputsOf,
} from "./output.ts"

const spec = (name: string, type: OutputSpec["type"] = "string"): OutputSpec => ({
  name,
  type,
  label: literal(name),
  description: name,
})

describe("markdownOfValue", () => {
  it("writes text as is, lists as bullets, objects as a table or JSON, nothing as a dash", () => {
    expect(markdownOfValue("fix")).toBe("fix")
    expect(markdownOfValue(null)).toBe("—")
    expect(markdownOfValue(["a", "b"])).toBe("- a\n- b")
    expect(markdownOfValue({ kind: "todo.item", id: "1", label: "#1" })).toBe("#1")
    expect(markdownOfValue([{ file: "a.ts", note: "x|y" }, { file: "b.ts" }])).toBe(
      "| file | note |\n| --- | --- |\n| a.ts | x\\|y |\n| b.ts |  |",
    )
    expect(markdownOfValue({ a: 1 })).toBe('```json\n{\n  "a": 1\n}\n```')
  })
})

describe("markdownOfOutput", () => {
  it("gives a text form's text, else each field under its label", () => {
    const text = {
      form: { form: "text" as const },
      specs: [spec("text", "markdown")],
      version: null,
    }
    expect(markdownOfOutput(text, { text: "## Done" }, (one) => one.name)).toBe("## Done")
    const fields = {
      form: { form: "fields" as const },
      specs: [spec("a"), spec("b")],
      version: null,
    }
    expect(markdownOfOutput(fields, { a: "x" }, (one) => one.name.toUpperCase())).toBe(
      "## A\n\nx\n\n## B\n\n—",
    )
    expect(jsonOfOutput(fields, { a: "x", other: 1 })).toBe('{\n  "a": "x",\n  "b": null\n}')
  })
})

describe("outputFileNameOf", () => {
  it("names the file after what ran and the day it ended", () => {
    const subject = { name: "Daily report" }
    expect(outputFileNameOf({ subject, endedAt: Date.UTC(2026, 11, 13, 10) }, "md")).toBe(
      "daily-report-2026-12-13.md",
    )
    expect(outputFileNameOf({ subject: { name: "Café !" }, endedAt: null }, "json")).toBe(
      "cafe.json",
    )
    expect(outputFileNameOf({ subject: { name: "!!" }, endedAt: null }, "md")).toBe("output.md")
  })
})

describe("sampleOutputsOf", () => {
  it("gives each field a sample of its type", () => {
    const samples = sampleOutputsOf(
      [spec("count", "number"), spec("files", { list: "string" }), spec("summary", "markdown")],
      (one) => one.name,
    )
    expect(samples).toEqual({ count: 3, files: ["files 1", "files 2"], summary: "**summary**: …" })
  })
})
