import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { issuesOf } from "../../shared/check.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { catalog, input, MR } from "../../shared/testFixtures.ts"
import { historyOf, pushed, undone } from "./edit.ts"
import {
  addField,
  addOutput,
  answerReaders,
  fieldReaders,
  fieldsOf,
  labelAnswer,
  nameProblem,
  outputsOf,
  removeField,
  removeOutput,
  renameField,
  setField,
  setOutput,
  typedName,
  withDefault,
  withRequired,
  withType,
  withTypeKey,
} from "./fields.ts"

const document: WorkflowDocument = {
  version: 1,
  label: "Test",
  inputs: [input("focus", "string"), input("focus_more", "string")],
  bindings: [{ kind: MR, inputs: { focus: { from: "target", field: "title" } } }],
  placement: { _tag: "Isolated", name: "focus" },
  steps: [
    {
      id: "fix",
      kind: "action",
      action: "agent:fix-findings",
      inputs: { findings: "{{ input.focus_more }}", focus: "Look at {{ input.focus }} first" },
    },
    {
      id: "go",
      kind: "ask",
      question: "Go on with {{input.focus}}?",
      fields: [input("note", "text", false)],
      choices: [
        { name: "yes", label: "Yes" },
        { name: "no", label: "No" },
      ],
    },
    {
      id: "check",
      kind: "if",
      cases: [
        {
          when: 'go.choice:yes AND NOT input.focus:"input.focus of old"',
          steps: [{ id: "say", kind: "ask", question: "{{ go.note }}" }],
        },
        { when: "go.choice:no OR go.note:yes", steps: [] },
      ],
    },
  ],
  outputs: { about: "{{ input.focus }}", said: "{{ go.note }}" },
}

describe("the inputs of a workflow", () => {
  it("renames one with whatever reads it, in one edit", () => {
    const next = renameField(document, null, 0, "scope")
    expect(next.inputs?.map((one) => one.name)).toEqual(["scope", "focus_more"])
    // A label never changed follows the name.
    expect(next.inputs?.[0]?.label).toEqual(literal("scope"))
    expect(next.steps[0]).toMatchObject({
      inputs: { findings: "{{ input.focus_more }}", focus: "Look at {{ input.scope }} first" },
    })
    expect(next.steps[1]).toMatchObject({ question: "Go on with {{ input.scope }}?" })
    const check = next.steps[2]
    // What is between quotes is a value, never a name.
    expect(check?.kind === "if" && check.cases[0]?.when).toBe(
      'go.choice:yes AND NOT input.scope:"input.focus of old"',
    )
    expect(next.outputs?.about).toBe("{{ input.scope }}")
    expect(next.bindings?.[0]?.inputs).toEqual({ scope: { from: "target", field: "title" } })
    expect(next.placement).toEqual({ _tag: "Isolated", name: "scope" })
    expect(undone(pushed(historyOf(document), next)).present).toBe(document)
  })

  it("keeps the name it has when the other is taken, or is not one", () => {
    expect(renameField(document, null, 0, "focus_more")).toBe(document)
    expect(renameField(document, null, 0, "")).toBe(document)
    expect(renameField(document, null, 7, "scope")).toBe(document)
  })

  it("says what reads one, by its card, before it goes", () => {
    const readers = fieldReaders(document, null, "focus")
    expect(readers.steps.map((step) => step.id)).toEqual(["fix", "go", "check"])
    expect(readers.outputs).toEqual(["about"])
    expect(fieldReaders(document, null, "focus_more").steps.map((step) => step.id)).toEqual(["fix"])
  })

  it("removes one with what filled it; what read it is a problem to fix", () => {
    const next = removeField(document, null, 0)
    expect(next.inputs?.map((one) => one.name)).toEqual(["focus_more"])
    expect(next.bindings).toEqual([{ kind: MR }])
    expect(issuesOf("test", next, catalog).map((one) => one.at)).toContain("steps.1.question")
    expect("inputs" in removeField(next, null, 0)).toBe(false)
  })

  it("adds one with a free name", () => {
    const next = addField(addField(document, null, "input"), null, "input")
    expect(next.inputs?.slice(2).map((one) => one.name)).toEqual(["input", "input_2"])
  })

  it("changes one, its name apart", () => {
    const next = setField(document, null, 0, { ...input("other", "number"), default: 3 })
    expect(next.inputs?.[0]).toMatchObject({ name: "focus", type: "number", default: 3 })
  })
})

describe("the form of a question", () => {
  it("renames a field with whatever reads it", () => {
    const next = renameField(document, "go", 0, "why")
    expect(fieldsOf(next, "go").map((one) => one.name)).toEqual(["why"])
    const check = next.steps[2]
    expect(check?.kind === "if" && check.cases[1]?.when).toBe("go.choice:no OR go.why:yes")
    expect(check?.kind === "if" && check.cases[0]?.steps[0]).toMatchObject({
      question: "{{ go.why }}",
    })
    expect(next.outputs?.said).toBe("{{ go.why }}")
  })

  it("takes no name a question gives already", () => {
    expect(nameProblem("choice", [], "go")).toBe("reserved")
    expect(nameProblem("choice", [], null)).toBeNull()
    expect(nameProblem("daive_x", [], null)).toBe("reserved")
    expect(renameField(document, "go", 0, "ok")).toBe(document)
  })

  it("adds and removes", () => {
    const next = addField(document, "go", "field")
    expect(fieldsOf(next, "go").map((one) => one.name)).toEqual(["note", "field"])
    const none = removeField(removeField(next, "go", 1), "go", 0)
    expect(none.steps[1]).not.toHaveProperty("fields")
  })
})

describe("the answers of a question", () => {
  it("renames one with the conditions on it", () => {
    const next = labelAnswer(document, "go", 0, "Ship it")
    expect(next.steps[1]).toMatchObject({
      choices: [
        { name: "ship_it", label: "Ship it" },
        { name: "no", label: "No" },
      ],
    })
    const check = next.steps[2]
    expect(check?.kind === "if" && check.cases.map((one) => one.when)).toEqual([
      'go.choice:ship_it AND NOT input.focus:"input.focus of old"',
      // A field that holds the same word is not the answer.
      "go.choice:no OR go.note:yes",
    ])
  })

  it("says what reads one", () => {
    expect(answerReaders(document, "go", "no").steps.map((step) => step.id)).toEqual(["check"])
    expect(answerReaders(document, "go", "maybe").steps).toEqual([])
  })
})

describe("the outputs of a workflow", () => {
  it("adds, renames in place, changes and removes", () => {
    const added = addOutput(document, "output")
    expect(outputsOf(added).at(-1)).toEqual(["output", ""])
    const named = setOutput(document, 0, ["subject", "{{ input.focus }}"])
    expect(outputsOf(named).map(([name]) => name)).toEqual(["subject", "said"])
    expect(setOutput(document, 0, ["said", ""])).toBe(document)
    expect("outputs" in removeOutput(removeOutput(document, 0), 0)).toBe(false)
  })
})

describe("a field", () => {
  it("is named as a step reads it", () => {
    expect(typedName("À quoi ça sert ?")).toBe("a_quoi_ca_sert_")
    expect(typedName("2 Turns")).toBe("turns")
  })

  it("keeps its default and the labels of its values while they fit its type", () => {
    const spec = withDefault(input("n", "string"), "3")
    expect(withType(spec, "text").default).toBe("3")
    expect(withType(spec, "number")).not.toHaveProperty("default")
    const choice = withTypeKey(spec, "choice", ["a", "b"])
    expect(choice.type).toEqual({ choice: ["a", "b"] })
    const labelled = { ...choice, choiceLabels: { a: literal("A"), b: literal("B") } }
    expect(withType(labelled, { choice: ["b"] }).choiceLabels).toEqual({ b: literal("B") })
    expect(withType(labelled, "string")).not.toHaveProperty("choiceLabels")
  })

  it("is required without saying so", () => {
    expect(withRequired(input("n", "string"), false).required).toBe(false)
    expect(withRequired(input("n", "string", false), true)).not.toHaveProperty("required")
  })
})
