import { type MyScript, SCRIPT_FILE_VERSION } from "@daive/plugin-scripts/shared"
import { TEMPLATE_FILE_VERSION, type TemplateFile } from "@daive/plugin-templates/shared"
import { type FieldInfo, literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { dataLaunchOf, type PageParts, pageIssues, scriptLaunchOf, viewInputsOf } from "./link.ts"
import { type PageDocument, pageText, readPage } from "./page.ts"

const KIND = "gitlab.merge_request"
const input = (name: string, type: "string" | "number" | "boolean", more: object = {}) => ({
  name,
  type,
  label: literal(name),
  ...more,
})
const output = (name: string, type: "string" | "number" | "boolean") => ({
  ...input(name, type),
  description: "",
})

const FORM: TemplateFile = {
  version: TEMPLATE_FILE_VERSION,
  label: "Form",
  description: "",
  inputs: [input("title", "string", { required: false })],
  outputs: [output("note", "string"), output("urgent", "boolean")],
}
const { outputs: _, ...BOARD_ONLY } = FORM
const BOARD: TemplateFile = BOARD_ONLY

const script = (over: Partial<MyScript> = {}): MyScript =>
  ({
    version: SCRIPT_FILE_VERSION,
    name: "send",
    label: literal("Send"),
    description: "",
    inputs: [input("note", "string")],
    outputs: [],
    bindings: [],
    writes: [],
    issues: [],
    approved: true,
    digest: "d",
    ...over,
  }) as unknown as MyScript

const field = (name: string, type: FieldInfo["type"]): FieldInfo => ({
  name,
  type,
  label: literal(name),
  description: "",
  trust: "team",
  lazy: false,
  builtin: false,
})

const PAGE: PageDocument = {
  version: 1,
  title: "Send a note",
  description: "",
  view: "form",
  script: "send",
}
const parts = (over: Partial<PageParts> = {}): PageParts => ({
  view: { file: FORM, issues: [] },
  script: script(),
  scripts: [script()],
  kinds: [{ kind: KIND, fields: [field("title", "string"), field("iid", "number")] }],
  ...over,
})
const wrong = (document: PageDocument, over: Partial<PageParts> = {}) =>
  pageIssues(document, parts(over)).map((one) => [one.code, one.at])

describe("a page's file", () => {
  it("reads back as written, and says why it does not read", () => {
    expect(readPage(pageText(PAGE))).toEqual({ document: PAGE, reason: null })
    for (const text of [null, "{", '{"version":2,"title":"","description":""}']) {
      const { document, reason } = readPage(text)
      expect(document).toBeNull()
      expect(reason).not.toBe("")
    }
  })
})

describe("what is wrong with a page", () => {
  it("nothing for a form whose answers its script takes by name", () => {
    expect(wrong(PAGE)).toEqual([])
    expect(wrong({ ...PAGE, target: KIND })).toEqual([])
  })

  it("says what is missing: a title, a view, a script, a kind", () => {
    const { view: _view, script: _script, ...bare } = PAGE
    expect(wrong({ ...bare, title: " " }, { view: null, script: null })).toEqual([
      ["pages.issue.titleEmpty", "title"],
      ["pages.issue.noView", "view"],
    ])
    expect(wrong(PAGE, { view: null })).toEqual([["pages.issue.viewUnknown", "view"]])
    expect(wrong(PAGE, { script: null })).toEqual([["pages.issue.scriptUnknown", "script"]])
    expect(wrong({ ...bare, view: "form" }, { script: null })).toEqual([
      ["pages.issue.formAlone", "script"],
    ])
    expect(wrong({ ...PAGE, target: "no.kind" })).toEqual([["pages.issue.targetUnknown", "target"]])
  })

  it("checks what the target gives the view, by type", () => {
    const at = "inputs.title"
    const given = (title: object, target: object = { target: KIND }) =>
      wrong({ ...PAGE, ...target, inputs: { title } as PageDocument["inputs"] } as PageDocument)
    expect(given({ field: "title" })).toEqual([])
    expect(given({ field: "nope" })).toEqual([["pages.issue.fieldUnknown", at]])
    expect(given({ field: "title" }, {})).toEqual([["pages.issue.inputNoTarget", at]])
    expect(given({ value: "mine" }, {})).toEqual([])
    expect(given({ value: [1] }, {}).map(([, where]) => where)).toEqual([at])
    expect(wrong({ ...PAGE, inputs: { other: { value: 1 } } })).toEqual([
      ["pages.issue.inputUnknown", "inputs.other"],
    ])
  })

  it("checks what the form gives the script, by type", () => {
    const at = "scriptInputs.note"
    expect(wrong({ ...PAGE, scriptInputs: { note: "nope" } })).toEqual([
      ["pages.issue.answerUnknown", at],
    ])
    const numbers = script({ inputs: [input("note", "number")] as MyScript["inputs"] })
    expect(wrong({ ...PAGE, scriptInputs: { note: "urgent" } }, { script: numbers })).toEqual([
      ["pages.issue.answerType", at],
    ])
    // Not of the same type: its name is not enough.
    expect(wrong(PAGE, { script: numbers })).toEqual([["pages.issue.scriptInputMissing", at]])
    expect(wrong({ ...PAGE, scriptInputs: { gone: "note" } })).toEqual([
      ["pages.issue.scriptInputUnknown", "scriptInputs.gone"],
    ])
  })

  it("a view without a form runs a script that only reads, and one alone", () => {
    const view = { file: BOARD, issues: [] }
    const reads = script({ inputs: [] })
    expect(wrong(PAGE, { view, script: reads })).toEqual([])
    expect(
      wrong(PAGE, {
        view,
        script: script({ inputs: [], writes: [{ function: "x.y", label: literal("Y") }] }),
      }),
    ).toEqual([["pages.issue.dataWrites", "script"]])
    const own = { file: { ...BOARD, data: { script: "send" } }, issues: [] }
    expect(wrong(PAGE, { view: own, script: reads, scripts: [reads] })).toEqual([
      ["pages.issue.dataTwice", "script"],
    ])
  })
})

describe("what is launched", () => {
  it("maps the answers, and leaves out what the script does not take", () => {
    expect(scriptLaunchOf(PAGE, FORM, script(), { note: "Hi", urgent: true })).toEqual({
      inputs: { note: "Hi" },
      issues: [],
    })
    const other = script({ inputs: [input("text", "string")] as MyScript["inputs"] })
    expect(
      scriptLaunchOf({ ...PAGE, scriptInputs: { text: "note" } }, FORM, other, { note: "Hi" })
        .inputs,
    ).toEqual({ text: "Hi" })
  })

  it("refuses an answer that is missing or of another type", () => {
    const launch = (note: never) => scriptLaunchOf(PAGE, FORM, script(), { note })
    expect(launch("" as never).issues.map((one) => one.code)).toEqual(["pages.issue.answerMissing"])
    const typed = launch({ a: 1 } as never)
    expect([typed.inputs, typed.issues.map((one) => one.at)]).toEqual([{}, ["note"]])
  })

  it("gives the view what I wrote first, then what the target gave", () => {
    const title = (document: PageDocument) =>
      viewInputsOf(document, FORM, { title: "Of the target" }).inputs.title
    expect(title(PAGE)).toBe("Of the target")
    expect(title({ ...PAGE, inputs: { title: { value: "Mine" } } })).toBe("Mine")
  })

  it("reads the data of a view without a form, never of a form", () => {
    const reads = script({ inputs: [input("title", "string")] as MyScript["inputs"] })
    const data = (view: TemplateFile) => dataLaunchOf(PAGE, view, reads, [reads], { title: "T" })
    expect(data(BOARD)).toMatchObject({ inputs: { title: "T" }, issues: [] })
    expect(data(FORM)).toBeNull()
  })
})
