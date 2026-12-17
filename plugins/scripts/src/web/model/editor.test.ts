import { type Issue, literal, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { ScriptMessages } from "../../messages.ts"
import { emptyFile, issuesAt, unplacedIssues } from "./draft.ts"
import {
  changedField,
  firstSectionWith,
  isUnknown,
  modeOf,
  PLACED,
  SECTION_FIELDS,
  SECTIONS,
  withNaming,
} from "./editor.ts"

const draft = (over: Partial<{ name: string; code: string }> = {}) => ({
  name: "greet",
  file: emptyFile(),
  code: "export default () => 1\n",
  ...over,
})

describe("the editor's modes", () => {
  it("is assisted unless advanced was chosen", () => {
    assert.strictEqual(modeOf("advanced"), "advanced")
    for (const stored of [null, "assisted", "", "Advanced", "vscode"]) {
      assert.strictEqual(modeOf(stored), "assisted")
    }
  })
})

describe("the editor's sections", () => {
  it("place each field in one section only", () => {
    assert.strictEqual(new Set(PLACED).size, PLACED.length)
    assert.deepStrictEqual(
      SECTIONS.flatMap((one) => SECTION_FIELDS[one]),
      PLACED,
    )
  })

  it("place every field of script.json that an issue can name", () => {
    const fields = ["name", "description", "inputs", "outputs", "bindings", "placement", "writes"]
    for (const field of fields) {
      assert.include(PLACED, field)
    }
  })

  it("find the first section with an issue, in the tabs' order", () => {
    assert.strictEqual(
      firstSectionWith((field) => field === "outputs" || field === "name"),
      "identity",
    )
    assert.strictEqual(
      firstSectionWith((field) => field === "bindings"),
      "launch",
    )
    assert.isUndefined(firstSectionWith(() => false))
  })

  it("leave above the tabs an issue of no section", () => {
    const stray: Issue = { code: "core.platform.unexpected", at: "elsewhere" }
    assert.deepStrictEqual(unplacedIssues([stray], PLACED), [stray])
    const placed: Issue = { code: "core.binding.kindUnknown", at: "bindings.0.kind" }
    assert.deepStrictEqual(unplacedIssues([placed], PLACED), [])
    assert.strictEqual(issuesAt([placed], "bindings").length, 1)
  })
})

describe("what a change touched", () => {
  it("names the field that differs: the name, then the code, then script.json's keys", () => {
    assert.isNull(changedField(draft(), draft()))
    assert.strictEqual(changedField(draft(), draft({ name: "other", code: "x" })), "name")
    assert.strictEqual(changedField(draft(), draft({ code: "x" })), "code")
    assert.strictEqual(
      changedField(draft(), { ...draft(), file: { ...emptyFile(), description: "Says hello." } }),
      "description",
    )
    assert.strictEqual(
      changedField(draft(), {
        ...draft(),
        file: { ...emptyFile(), inputs: [{ name: "a", type: "string", label: literal("A") }] },
      }),
      "inputs",
    )
  })
})

describe("the naming of a new script", () => {
  const file = { ...emptyFile(), title: "Old", description: "Already written." }

  it("sets the title, and drops it when the person left it empty", () => {
    assert.strictEqual(withNaming(file, { name: "a", title: "New", description: "" }).title, "New")
    assert.isUndefined(withNaming(file, { name: "a", title: "", description: "" }).title)
  })

  it("keeps the description it has unless the person wrote another", () => {
    assert.strictEqual(
      withNaming(file, { name: "a", title: "T", description: "" }).description,
      "Already written.",
    )
    assert.strictEqual(
      withNaming(file, { name: "a", title: "T", description: "New." }).description,
      "New.",
    )
  })
})

describe("a script that is not there", () => {
  it("is told by the refusal's unknown key, not by another text", () => {
    const unknown: Text = ScriptMessages.text("refused.unknown", { name: "x" })
    assert.isTrue(isUnknown(unknown))
    assert.isFalse(isUnknown(ScriptMessages.text("refused.nameTaken", { name: "x" })))
    assert.isFalse(isUnknown({ key: "core.platform.unexpected" }))
    assert.isFalse(isUnknown({ literal: "scripts.refused.unknown" }))
  })
})
