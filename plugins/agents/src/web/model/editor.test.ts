import {
  bindingsWithKind,
  bindingsWithSource,
  type FieldInfo,
  type InputSpec,
  literal,
  type TargetKindInfo,
  type Text,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { AgentMessages } from "../../messages.ts"
import { emptyDocument } from "../../shared/document.ts"
import { documentOfTemplate, templateOf } from "../../shared/templates.ts"
import {
  addCheck,
  anchorOf,
  changedSections,
  checksOf,
  countBySection,
  countsOf,
  type Draft,
  declareInputs,
  draftOfFile,
  draftOfNew,
  draftOfSaved,
  duplicateOf,
  editorIssues,
  firstIssue,
  inputNameProblem,
  insertAt,
  isDirty,
  isFilled,
  isFilledByTarget,
  issuesByAnchor,
  newCheckName,
  removeCheck,
  reorderChecks,
  repairsOf,
  SECTIONS,
  STEP_IDS,
  STEPS,
  sectionOfPath,
  sectionsShown,
  setButton,
  setEffort,
  setInputs,
  setLabel,
  setModel,
  setName,
  setOutput,
  setPlacement,
  setRepair,
  setTools,
  setTurns,
  shownIssues,
  stepOf,
  toggleStage,
  typedCheckName,
  typedInputName,
  typeOfName,
  undeclaredOf,
  updateCheck,
  usageOf,
  withBindings,
} from "./editor.ts"

const render = (text: Text) => ("literal" in text ? text.literal : text.key)

const fixCi = () => {
  const template = templateOf("fix-ci")
  if (template === undefined) throw new Error("no fix-ci template")
  return documentOfTemplate(template, render)
}

const NO_CATALOG = { targetKinds: [], operations: [] }

const issue = (code: string) => `${AgentMessages.namespace}.issue.${code}`

const field = (
  name: string,
  type: FieldInfo["type"],
  trust: FieldInfo["trust"] = "own",
): FieldInfo => ({
  name,
  type,
  label: { literal: name },
  description: name,
  trust,
  lazy: false,
  builtin: false,
})

const mergeRequest: TargetKindInfo = {
  kind: "gitlab.merge_request",
  plugin: "gitlab",
  label: { literal: "Merge request" },
  plural: { literal: "Merge requests" },
  fields: [
    field("url", "url"),
    field("source_branch", "branch"),
    field("target_branch", "branch"),
    field("failed_jobs", "markdown", "outside"),
    field("title", "string", "team"),
  ],
  stages: [
    { id: "pipelineFailed", label: { literal: "Failed" }, rule: { literal: "" }, tone: "danger" },
  ],
  hasBranch: true,
  parses: true,
  events: [],
  views: [],
}

const plugged = (draft: Draft, kind: TargetKindInfo): Draft =>
  withBindings(draft, bindingsWithKind(draft.document.bindings, draft.document.inputs, kind, true))

describe("a draft on disk", () => {
  it("is new, based on its file, its key following its title while they agree", () => {
    const document = { ...emptyDocument(), label: "Fix the CI", name: "fix-the-ci" }
    const draft = draftOfFile(document, "digest1")
    assert.strictEqual(draft.base, "digest1")
    assert.strictEqual(draft.previous, null)
    assert.isTrue(draft.keyFollowsLabel)
    assert.isFalse(draftOfFile({ ...document, name: "fix-ci" }, "d").keyFollowsLabel)
    assert.isFalse(isDirty(draft))
  })
})

describe("the editor's draft", () => {
  it("makes the key from the title until the person types one", () => {
    let draft = setLabel(draftOfNew(), "Fix the CI")
    assert.strictEqual(draft.document.name, "fix-the-ci")
    draft = setName(draft, "Fix CI")
    assert.strictEqual(draft.document.name, "fix-ci")
    draft = setLabel(draft, "Fix the CI fast")
    assert.strictEqual(draft.document.name, "fix-ci")
    // Emptied, the key follows the title again.
    draft = setName(draft, "")
    assert.strictEqual(draft.document.name, "fix-the-ci-fast")
    assert.isTrue(draft.keyFollowsLabel)
  })

  it("never changes the key of a saved agent with its title", () => {
    const draft = setLabel(draftOfSaved(fixCi(), "d"), "Another name")
    assert.strictEqual(draft.document.name, "fix-ci")
    assert.strictEqual(setName(draft, "").document.name, "")
  })

  it("is dirty once something changed, clean once it is back", () => {
    const draft = draftOfSaved(fixCi(), "d")
    assert.isFalse(isDirty(draft))
    const changed = setTurns(draft, "10")
    assert.isTrue(isDirty(changed))
    assert.isFalse(isDirty(setTurns(changed, "60")))
    assert.isFalse("limits" in setTurns(draft, " ").document)
  })

  it("has no unsaved change while a new agent is as it started, empty or from a template", () => {
    assert.isFalse(isDirty(draftOfNew()))
    const fromTemplate = draftOfNew(fixCi())
    assert.isFalse(isDirty(fromTemplate))
    assert.isTrue(isDirty(setLabel(fromTemplate, "Fix the CI fast")))
  })

  it("keeps the next-step button as typed, and drops it once it says nothing", () => {
    const draft = draftOfSaved(fixCi(), "d")
    const set = setButton(draft, { label: "CI", icon: "wrench" })
    assert.deepStrictEqual(set.document.button, { label: "CI", icon: "wrench" })
    assert.isTrue(isDirty(set))
    assert.strictEqual(sectionOfPath("button.label"), "identity")
    const cleared = setButton(set, { label: "" })
    assert.isFalse("button" in cleared.document)
    assert.isFalse(isDirty(cleared))
  })

  it("keeps the model as chosen: none for the default, empty while an id is typed", () => {
    const draft = draftOfSaved(fixCi(), "d")
    assert.strictEqual(setModel(draft, "opus").document.model, "opus")
    assert.strictEqual(setModel(draft, "").document.model, "")
    assert.isFalse("model" in setModel(setModel(draft, "opus"), undefined).document)
    assert.isFalse("effort" in setEffort(draft, null).document)
    assert.strictEqual(setEffort(draft, "max").document.effort, "max")
  })

  it("keeps its tools, no key for none", () => {
    const draft = draftOfSaved(fixCi(), "d")
    assert.deepStrictEqual(setTools(draft, ["gitlab.post_review"]).document.tools, [
      "gitlab.post_review",
    ])
    assert.isFalse("tools" in setTools(draft, []).document)
  })

  it("inserts a placeholder at the caret", () => {
    assert.deepStrictEqual(insertAt("Fix  now", 4, 4, "mr"), {
      text: "Fix {{ mr }} now",
      caret: 12,
    })
    assert.deepStrictEqual(insertAt("Fix it now", 4, 6, "mr"), {
      text: "Fix {{ mr }} now",
      caret: 12,
    })
  })

  it("turns a recommended stage on and off", () => {
    const draft = draftOfSaved(fixCi(), "d")
    const off = toggleStage(draft, "gitlab.merge_request", "pipelineFailed")
    assert.isUndefined(off.document.bindings[0]?.recommendAt)
    const on = toggleStage(off, "gitlab.merge_request", "conflicts")
    assert.deepStrictEqual(on.document.bindings[0]?.recommendAt, ["conflicts"])
  })

  /** The inputs of `draft`, the one at `index` changed, or taken away. */
  const inputsWith = (draft: Draft, index: number, change: Partial<InputSpec> | null) =>
    draft.document.inputs.flatMap((one, at) =>
      at !== index ? [one] : change === null ? [] : [{ ...one, ...change }],
    )
  const updateInput = (draft: Draft, index: number, change: Partial<InputSpec> | null) =>
    setInputs(draft, inputsWith(draft, index, change))

  it("carries a renamed input into the instructions and the bindings", () => {
    const draft = updateInput(draftOfSaved(fixCi(), "d"), 2, { name: "jobs" })
    assert.include(draft.document.instructions, "{{ jobs }}")
    assert.notInclude(draft.document.instructions, "failed_jobs")
    assert.deepStrictEqual(draft.document.bindings[0]?.inputs?.jobs, {
      from: "target",
      field: "failed_jobs",
    })
    assert.isUndefined(draft.document.bindings[0]?.inputs?.failed_jobs)
  })

  it("carries a renamed input into the isolated copy named after it", () => {
    const isolated = setPlacement(draftOfSaved(fixCi(), "d"), "Isolated", "branch")
    const renamed = updateInput(isolated, 1, { name: "source" })
    assert.deepStrictEqual(renamed.document.placement, { _tag: "Isolated", name: "source" })
    // A change that keeps its name leaves the rest as it is.
    const relabelled = updateInput(isolated, 1, { label: literal("Source") })
    assert.strictEqual(relabelled.document.instructions, isolated.document.instructions)
    assert.deepStrictEqual(relabelled.document.inputs[1]?.label, literal("Source"))
  })

  it("removes what fills an input with it, unless another of the same name stays", () => {
    const removed = updateInput(draftOfSaved(fixCi(), "d"), 1, null)
    assert.isUndefined(removed.document.bindings[0]?.inputs?.branch)
    assert.lengthOf(removed.document.inputs, 2)
    const branch = { name: "branch", type: "branch" as const, label: literal("Branch") }
    const twice = draftOfSaved({ ...fixCi(), inputs: [...fixCi().inputs, branch] }, "d")
    assert.isDefined(updateInput(twice, 3, null).document.bindings[0]?.inputs?.branch)
  })

  it("names an isolated copy after an input, or after the agent", () => {
    assert.deepStrictEqual(setPlacement(draftOfNew(), "Isolated", "name").document.placement, {
      _tag: "Isolated",
      name: "name",
    })
    assert.deepStrictEqual(setPlacement(draftOfNew(), "Isolated", "").document.placement, {
      _tag: "Isolated",
    })
    assert.deepStrictEqual(setPlacement(draftOfNew(), "TargetBranch").document.placement, {
      _tag: "TargetBranch",
    })
  })
})

describe("the issues of the editor", () => {
  const broken = draftOfSaved(
    {
      ...emptyDocument(),
      name: "Bad",
      instructions: "Fix {{ nothing }}",
      inputs: [{ name: "x", type: "string" as const, label: literal("") }],
      limits: { turns: 0 },
    },
    "d",
  )

  it("are shown under their field, an input's at the input itself", () => {
    const { blocking } = editorIssues(broken, NO_CATALOG)
    const anchors = [...issuesByAnchor(blocking).keys()]
    assert.deepStrictEqual(anchors, ["name", "label", "inputs.0", "instructions", "limits"])
    assert.strictEqual(anchorOf({ code: "x", at: "bindings.0.kind" }), "bindings")
    assert.strictEqual(anchorOf({ code: "x", at: "effort" }), "model")
    assert.strictEqual(anchorOf({ code: "x" }), "label")
  })

  it("take a save to the first one in the order of the page", () => {
    const { blocking } = editorIssues(broken, NO_CATALOG)
    assert.strictEqual(firstIssue(blocking)?.at, "label")
    assert.strictEqual(
      firstIssue(blocking.filter((one) => one.at === "limits.turns" || one.at === "instructions"))
        ?.at,
      "instructions",
    )
    assert.isNull(firstIssue([]))
  })

  it("count in the section they lie in, for the outline", () => {
    const { blocking } = editorIssues(broken, NO_CATALOG)
    assert.deepStrictEqual(
      [...countBySection(blocking).entries()],
      [
        ["identity", 2],
        ["inputs", 1],
        ["instructions", 1],
        ["limits", 1],
      ],
    )
    assert.strictEqual(sectionOfPath("bindings.0.recommendAt"), "recommend")
    assert.strictEqual(sectionOfPath("bindings.0.recommendIn"), "recommend")
    assert.strictEqual(sectionOfPath("bindings.0.inputs.mr"), "targets")
    assert.strictEqual(sectionOfPath("effort"), "model")
    assert.strictEqual(sectionOfPath("outputs.0.name"), "output")
    assert.strictEqual(sectionOfPath("output"), "output")
    assert.strictEqual(sectionOfPath("effects"), "limits")
    assert.strictEqual(sectionOfPath("tools.0"), "tools")
  })

  it("of a new agent show once their field is touched, all of them after a save", () => {
    const { blocking } = editorIssues(broken, NO_CATALOG)
    const options = { isNew: true, showAll: false, touched: ["instructions"] }
    assert.deepStrictEqual(
      shownIssues(blocking, options).map((one) => one.at),
      ["instructions"],
    )
    assert.lengthOf(shownIssues(blocking, { ...options, showAll: true }), blocking.length)
    assert.lengthOf(shownIssues(blocking, { ...options, isNew: false }), blocking.length)
  })

  it("say a key another agent has, as I type it", () => {
    const draft = draftOfNew({ ...fixCi(), name: "review" })
    const { blocking } = editorIssues(draft, NO_CATALOG, new Set(["review"]))
    assert.deepStrictEqual(blocking, [
      { code: issue("nameTaken"), params: { name: "review" }, at: "name" },
    ])
    assert.deepStrictEqual(editorIssues(draft, NO_CATALOG, new Set(["other"])).blocking, [])
  })

  it("leave the empty key to the empty title while the key follows it", () => {
    const codes = (draft: Draft) => editorIssues(draft, NO_CATALOG).blocking.map((one) => one.code)
    assert.notInclude(codes(draftOfNew()), issue("nameEmpty"))
    assert.include(codes(draftOfNew()), issue("labelEmpty"))
    assert.include(codes(setName(setLabel(draftOfNew(), "A"), "-")), issue("nameInvalid"))
  })

  it("name a kind or an operation no plugin brings apart, without blocking the save", () => {
    const { blocking, environment } = editorIssues(draftOfSaved(fixCi(), "d"), NO_CATALOG)
    assert.deepStrictEqual(blocking, [])
    assert.deepStrictEqual(
      environment.map((one) => one.at),
      ["bindings.0.kind", "tools.0"],
    )
    const known = editorIssues(draftOfSaved(fixCi(), "d"), {
      targetKinds: [mergeRequest],
      operations: [],
    })
    assert.deepStrictEqual(
      known.environment.map((one) => one.at),
      ["tools.0"],
    )
  })
})

describe("the output of the editor", () => {
  const summary = {
    name: "summary",
    type: "markdown" as const,
    label: literal("Summary"),
    description: "Done.",
  }

  it("is set as the shared editor gives it, without empty keys", () => {
    const withFields = setOutput(draftOfNew(), { form: "fields" }, [summary])
    assert.deepStrictEqual(
      [withFields.document.output, withFields.document.outputs],
      [{ form: "fields" }, [summary]],
    )
    const none = setOutput(withFields, undefined, [])
    assert.isFalse("output" in none.document || "outputs" in none.document)
    assert.deepStrictEqual(setOutput(draftOfNew(), { form: "text" }, []).document.output, {
      form: "text",
    })
  })

  it("keeps no form an agent file does not take", () => {
    const view = setOutput(draftOfNew(), { form: "view", presenter: "x", ref: "y" }, [summary])
    assert.isFalse("output" in view.document)
    assert.deepStrictEqual(view.document.outputs, [summary])
  })
})

describe("the inputs of the editor", () => {
  it("refuse a name that is not one, one taken or one Daive keeps", () => {
    const inputs = fixCi().inputs
    assert.isNull(inputNameProblem("", inputs))
    assert.isNull(inputNameProblem("ticket", inputs))
    assert.strictEqual(inputNameProblem("mr", inputs), "exists")
    assert.strictEqual(inputNameProblem("2fast", inputs), "invalid")
    assert.strictEqual(inputNameProblem("daive_run", inputs), "reserved")
  })

  it("take their name as typed, their type from their name", () => {
    assert.strictEqual(typedInputName("Failed Jobs"), "failed_jobs")
    assert.strictEqual(typeOfName("failed_jobs"), "markdown")
    assert.strictEqual(typeOfName("target_branch"), "branch")
    assert.strictEqual(typeOfName("ticket"), "string")
  })

  it("count how often the instructions use each one", () => {
    const counts = usageOf({ ...fixCi(), instructions: "{{ mr }} {{mr}} {{ branch }}" })
    assert.strictEqual(counts.get("mr"), 2)
    assert.strictEqual(counts.get("branch"), 1)
    assert.isUndefined(counts.get("failed_jobs"))
  })

  it("are declared from the placeholders the instructions use, and filled by the target", () => {
    let draft = plugged(draftOfNew(), mergeRequest)
    draft = {
      ...draft,
      document: {
        ...draft.document,
        instructions: "Rebase {{ branch }} on {{ target_branch }} for {{ who }} {{ 2bad }}",
      },
    }
    assert.deepStrictEqual(undeclaredOf(draft.document), ["branch", "target_branch", "who"])
    draft = declareInputs(draft, undeclaredOf(draft.document), [mergeRequest])
    assert.deepStrictEqual(undeclaredOf(draft.document), [])
    assert.deepStrictEqual(draft.document.bindings[0]?.inputs, {
      branch: { from: "target", field: "source_branch" },
      target_branch: { from: "target", field: "target_branch" },
    })
    assert.strictEqual(draft.document.inputs[0]?.type, "branch")
    assert.isTrue(isFilledByTarget(draft.document, "branch"))
    assert.isFalse(isFilledByTarget(draft.document, "who"))
    // Declared once, never twice.
    assert.strictEqual(declareInputs(draft, ["who"], [mergeRequest]), draft)
  })

  it("are labelled after the field of the target that fills them, in the reader's words", () => {
    let draft = plugged(draftOfNew(), mergeRequest)
    const words = (text: Text) => ("literal" in text ? `[${text.literal}]` : text.key)
    draft = declareInputs(draft, ["branch", "who"], [mergeRequest], words)
    assert.deepStrictEqual(
      draft.document.inputs.map((one) => one.label),
      [literal("[source_branch]"), literal("Who")],
    )
  })
})

describe("the targets of the editor", () => {
  it("set a source, typed at launch with none", () => {
    const draft = draftOfSaved(fixCi(), "d")
    const typed = withBindings(
      draft,
      bindingsWithSource(draft.document.bindings, "gitlab.merge_request", "branch", null),
    )
    assert.isUndefined(typed.document.bindings[0]?.inputs?.branch)
    assert.isTrue(isDirty(typed))
  })
})

describe("the sections of the editor", () => {
  it("show the recommendation only for a kind with stages", () => {
    assert.notInclude(sectionsShown(draftOfNew().document, [mergeRequest]), "recommend")
    const bound = plugged(draftOfNew(), mergeRequest)
    assert.include(sectionsShown(bound.document, [mergeRequest]), "recommend")
    assert.deepStrictEqual(sectionsShown(bound.document, [mergeRequest]), [...SECTIONS])
  })

  it("are each in one step, in the same order, so that a problem always has its step", () => {
    assert.deepStrictEqual(
      STEP_IDS.flatMap((step): ReadonlyArray<string> => STEPS[step]),
      [...SECTIONS],
    )
    assert.strictEqual(stepOf("identity"), "identity")
    assert.strictEqual(stepOf(sectionOfPath("inputs.2.name")), "launch")
    assert.strictEqual(stepOf(sectionOfPath("limits.turns")), "rights")
  })

  it("are filled once they hold something", () => {
    assert.isFalse(isFilled(draftOfNew().document, "identity"))
    assert.isTrue(isFilled(fixCi(), "identity"))
    assert.isTrue(isFilled(fixCi(), "targets"))
    assert.isTrue(isFilled(fixCi(), "recommend"))
    assert.isTrue(isFilled(fixCi(), "placement"))
    assert.isTrue(isFilled(fixCi(), "model"))
    assert.isTrue(isFilled(fixCi(), "limits"))
    assert.isFalse(isFilled(draftOfNew().document, "tools"))
    assert.isFalse(isFilled(draftOfNew().document, "output"))
    assert.isFalse(isFilled(draftOfNew().document, "placement"))
    assert.isTrue(isFilled(draftOfNew().document, "autonomy"))
  })

  it("follow the page's order: the output after the instructions, the limits last", () => {
    assert.strictEqual(SECTIONS.indexOf("output"), SECTIONS.indexOf("instructions") + 1)
    assert.strictEqual(SECTIONS.at(-1), "limits")
  })

  it("count words and characters of the instructions", () => {
    assert.deepStrictEqual(countsOf("  Fix the CI\nnow "), { words: 4, characters: 17 })
    assert.deepStrictEqual(countsOf(""), { words: 0, characters: 0 })
  })

  it("copy an agent under a free key, as a new one", () => {
    const copy = duplicateOf(fixCi(), "Copy", new Set(["fix-ci-copy"]))
    assert.strictEqual(copy.document.name, "fix-ci-copy-2")
    assert.strictEqual(copy.document.label, "Copy")
    assert.isNull(copy.previous)
    assert.isFalse(copy.keyFollowsLabel)
  })
})

describe("changedSections", () => {
  it("names the sections a proposal changes, in the page's order", () => {
    const current = { ...emptyDocument(), name: "a", label: "A", instructions: "Do it" }
    assert.deepStrictEqual(changedSections(current, current), [])
    assert.deepStrictEqual(
      changedSections(current, { ...current, model: "opus", instructions: "Do it well" }),
      ["instructions", "model"],
    )
    assert.deepStrictEqual(changedSections(current, { ...current, label: "B" }), ["identity"])
    assert.deepStrictEqual(
      changedSections(current, { ...current, tools: ["x.y"], limits: { turns: 5 } }),
      ["tools", "limits"],
    )
  })

  it("tells the targets from their recommendation stages", () => {
    const current = {
      ...emptyDocument(),
      bindings: [{ kind: "gitlab.merge_request", inputs: {}, recommendAt: [] }],
    }
    assert.deepStrictEqual(
      changedSections(current, {
        ...current,
        bindings: [{ kind: "gitlab.merge_request", inputs: {}, recommendAt: ["conflicts"] }],
      }),
      ["recommend"],
    )
    assert.deepStrictEqual(changedSections(current, { ...current, bindings: [] }), [
      "targets",
      "recommend",
    ])
  })
})

describe("the checks of an agent", () => {
  const twoChecks = () => {
    const added = addCheck(addCheck(draftOfNew()))
    return updateCheck(updateCheck(added, 0, { run: "pnpm test" }), 1, {
      run: "pnpm typecheck",
      timeout: "300",
    })
  }

  it("are added named, two of them in order, five at most", () => {
    const draft = twoChecks()
    assert.deepStrictEqual(draft.document.checks, {
      commands: [
        { name: "test", run: "pnpm test" },
        { name: "types", run: "pnpm typecheck", timeout: 300 },
      ],
    })
    let full = draft
    for (let n = 0; n < 6; n += 1) full = addCheck(full)
    assert.strictEqual(checksOf(full.document).length, 5)
    assert.deepStrictEqual(
      checksOf(full.document).map((one) => one.name),
      ["test", "types", "lint", "build", "check-2"],
    )
    assert.strictEqual(
      newCheckName([{ name: "check-2", run: "" }, ...checksOf(full.document)]),
      "check-3",
    )
  })

  it("move, and the file follows the order", () => {
    const moved = reorderChecks(twoChecks(), [1, 0])
    assert.deepStrictEqual(
      checksOf(moved.document).map((one) => one.name),
      ["types", "test"],
    )
    // An order that does not name every check changes nothing.
    assert.strictEqual(reorderChecks(moved, [0]), moved)
  })

  it("leave the file with the last one, and with it whether it repairs", () => {
    const off = setRepair(twoChecks(), false)
    assert.isFalse(repairsOf(off.document))
    assert.strictEqual(off.document.checks?.repair, false)
    assert.isUndefined(setRepair(off, true).document.checks?.repair)
    const gone = removeCheck(removeCheck(off, 0), 0)
    assert.notProperty(gone.document, "checks")
    assert.isFalse(isDirty({ ...gone, saved: draftOfNew().document }))
    assert.strictEqual(setRepair(gone, false), gone)
  })

  it("forget a timeout typed empty, and type names as keys", () => {
    const draft = updateCheck(twoChecks(), 1, { timeout: " " })
    assert.notProperty(checksOf(draft.document)[1] ?? {}, "timeout")
    assert.strictEqual(typedCheckName("Unit Tests"), "unit-tests")
  })

  it("say their issues under the field of their row, in their own section", () => {
    const draft = updateCheck(twoChecks(), 1, { name: "test" })
    const { blocking } = editorIssues(draft, { targetKinds: [], operations: [] })
    const duplicate = blocking.find((issue) => issue.at === "checks.commands.1.name")
    if (duplicate === undefined) throw new Error("no issue for a name given twice")
    assert.strictEqual(anchorOf(duplicate), "checks.commands.1.name")
    assert.strictEqual(sectionOfPath(duplicate.at), "checks")
    assert.strictEqual(anchorOf({ ...duplicate, at: "checks.commands" }), "checks")
    assert.isTrue(isFilled(draft.document, "checks"))
    assert.isFalse(isFilled(draftOfNew().document, "checks"))
    assert.deepStrictEqual(changedSections(draftOfNew().document, draft.document), ["checks"])
  })
})
