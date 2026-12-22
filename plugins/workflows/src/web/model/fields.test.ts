import { type InputSpec, literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { issuesOf } from "../../shared/check.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { catalog, input, MR } from "../../shared/testFixtures.ts"
import { historyOf, pushed, undone } from "./edit.ts"
import {
  addOutput,
  answerReaders,
  type FormOf,
  fieldReaders,
  fieldsOf,
  labelAnswer,
  outputsOf,
  removeOutput,
  reservedIn,
  setFields,
  setOutput,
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

/** The fields of `form`, the one at `index` changed, or taken away; a label follows its name. */
const changed = (
  from: WorkflowDocument,
  form: FormOf,
  index: number,
  change: Partial<InputSpec> | null,
): WorkflowDocument =>
  setFields(
    from,
    form,
    fieldsOf(from, form).flatMap((one, at) =>
      at !== index
        ? [one]
        : change === null
          ? []
          : [{ ...one, ...change, label: literal(change.name ?? one.name) }],
    ),
  )

describe("the inputs of a workflow", () => {
  it("renames one with whatever reads it, in one edit", () => {
    const next = changed(document, null, 0, { name: "scope" })
    expect(next.inputs?.map((one) => one.name)).toEqual(["scope", "focus_more"])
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

  it("renames a field in one, at any depth, with whatever reads it", () => {
    const person: InputSpec = {
      ...input("person", "string"),
      type: { record: { home: { record: { city: "string" } } } },
    }
    const reading: WorkflowDocument = {
      ...document,
      inputs: [person],
      steps: [
        { id: "go", kind: "ask", question: "{{ input.person.home.city }}?" },
        { id: "far", kind: "if", cases: [{ when: "input.person.home.city:Paris", steps: [] }] },
      ],
      outputs: { all: "{{ input.person }}" },
    }
    const next = changed(changed(reading, null, 0, { name: "who" }), null, 0, {
      type: { record: { home: { record: { town: "string" } } } },
    })
    expect(next.steps).toMatchObject([
      { question: "{{ input.who.home.town }}?" },
      { cases: [{ when: "input.who.home.town:Paris" }] },
    ])
    expect(next.outputs).toEqual({ all: "{{ input.who }}" })
  })

  it("says what reads one, by its card, before it goes", () => {
    const readers = fieldReaders(document, null, "focus")
    expect(readers.steps.map((step) => step.id)).toEqual(["fix", "go", "check"])
    expect(readers.outputs).toEqual(["about"])
    expect(fieldReaders(document, null, "focus_more").steps.map((step) => step.id)).toEqual(["fix"])
  })

  it("removes one with what filled it; what read it is a problem to fix", () => {
    const next = changed(document, null, 0, null)
    expect(next.inputs?.map((one) => one.name)).toEqual(["focus_more"])
    expect(next.bindings).toEqual([{ kind: MR }])
    expect(issuesOf("test", next, catalog).map((one) => one.at)).toContain("steps.1.question")
    expect("inputs" in changed(next, null, 0, null)).toBe(false)
  })
})

describe("the form of a question", () => {
  it("renames a field with whatever reads it", () => {
    const next = changed(document, "go", 0, { name: "why" })
    expect(fieldsOf(next, "go").map((one) => one.name)).toEqual(["why"])
    const check = next.steps[2]
    expect(check?.kind === "if" && check.cases[1]?.when).toBe("go.choice:no OR go.why:yes")
    expect(check?.kind === "if" && check.cases[0]?.steps[0]).toMatchObject({
      question: "{{ go.why }}",
    })
    expect(next.outputs?.said).toBe("{{ go.why }}")
  })

  it("takes no name a question gives already", () => {
    expect(reservedIn("go")).toContain("choice")
    expect(reservedIn(null)).toEqual([])
  })

  it("is no form once it has no field", () => {
    expect(changed(document, "go", 0, null).steps[1]).not.toHaveProperty("fields")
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
