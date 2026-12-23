import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { ScriptFile } from "../../shared/script.ts"
import { isStarter, starterOf } from "../../shared/starters.ts"
import {
  draftIssues,
  draftOf,
  emptyFile,
  hasShapeIssues,
  insertTextOf,
  issueShows,
  issuesAt,
  launchIssuesOf,
  newDraft,
  sameDraft,
  slugOf,
  unplacedIssues,
  withInputs,
  withPlacement,
} from "./draft.ts"

describe("a new draft", () => {
  it("starts from the blank starter, or the one asked for", () => {
    assert.strictEqual(newDraft().code, starterOf("blank"))
    assert.strictEqual(newDraft("launch").code, starterOf("launch"))
    assert.isTrue(isStarter(newDraft().code))
    assert.strictEqual(newDraft().name, "")
  })

  it("is the draft of a saved script, or of its source", () => {
    const file = { ...emptyFile(), description: "Says hello." }
    const draft = draftOf({ name: "greet", file, code: "x" })
    assert.deepStrictEqual(draft, { name: "greet", file, code: "x" })
  })

  it("compares by what would be saved", () => {
    const draft = newDraft()
    assert.isTrue(sameDraft(draft, { ...draft }))
    assert.isFalse(sameDraft(draft, { ...draft, name: "x" }))
    assert.isFalse(sameDraft(draft, { ...draft, code: "x" }))
    assert.isFalse(sameDraft(draft, { ...draft, file: { ...draft.file, description: "x" } }))
  })
})

describe("the issues of a draft", () => {
  it("tells what the server would refuse, each on its field", () => {
    const draft = {
      ...newDraft(),
      name: "Bad",
      file: {
        ...emptyFile(),
        inputs: [{ name: "Bad Input", type: "string" as const, label: literal("x") }],
        outputs: [{ name: "Bad", type: "string" as const, label: literal("x"), description: "" }],
        bindings: [{ kind: "" }],
      },
    }
    const issues = draftIssues(draft)
    assert.deepStrictEqual(
      issues.map((issue) => issue.at),
      ["name", "description", "inputs.0.name", "outputs.0.name", "bindings.0.kind"],
    )
    assert.strictEqual(issuesAt(issues, "bindings").length, 1)
    assert.deepStrictEqual(
      unplacedIssues(issues, ["name", "description", "inputs", "outputs", "bindings"]),
      [],
    )
    assert.isTrue(hasShapeIssues(draft))
  })

  it("has no shape issue in a file that reads well, even when it is not saveable yet", () => {
    assert.isFalse(hasShapeIssues(newDraft()))
    assert.isAbove(draftIssues(newDraft()).length, 0)
  })

  it("shows no issue on a new script before I type or save", () => {
    const [issue] = draftIssues(newDraft())
    assert.isDefined(issue)
    if (issue === undefined) return
    const fresh = { attempted: false, dirty: false, saved: false, touched: new Set<string>() }
    assert.isFalse(issueShows(issue, fresh))
    assert.isTrue(issueShows(issue, { ...fresh, attempted: true }))
    assert.isTrue(issueShows(issue, { ...fresh, dirty: true, touched: new Set([issue.at ?? ""]) }))
    assert.isFalse(issueShows(issue, { ...fresh, dirty: true, touched: new Set(["elsewhere"]) }))
    // A saved script shows its issues as it is: they are why it cannot run.
    assert.isTrue(issueShows(issue, { ...fresh, saved: true }))
    assert.isFalse(issueShows(issue, { ...fresh, saved: true, dirty: true }))
  })

  it("has the core's launch issues, each on its field", () => {
    const draft = {
      ...newDraft(),
      name: "watch",
      file: {
        ...emptyFile(),
        description: "Watches.",
        inputs: [
          { name: "a", type: "string" as const, label: literal("A") },
          { name: "a", type: "string" as const, label: literal("A") },
        ],
        bindings: [{ kind: "nope" }],
      },
    }
    const issues = launchIssuesOf(draft, { kinds: [] })
    assert.includeMembers(
      issues.map((issue) => `${issue.at}: ${issue.code}`),
      ["inputs.1.name: core.def.inputDuplicate", "bindings.0.kind: core.binding.kindUnknown"],
    )
    assert.deepStrictEqual(
      launchIssuesOf(
        { ...draft, file: { ...draft.file, inputs: [], bindings: [] } },
        { kinds: [] },
      ),
      [],
    )
  })
})

describe("the pieces of a form", () => {
  it("keeps the default placement out of the file, and names an isolated copy after an input", () => {
    const file = emptyFile()
    assert.isUndefined(withPlacement(withPlacement(file, "TargetBranch"), "Here").placement)
    assert.deepStrictEqual(withPlacement(file, "Isolated", "branch").placement, {
      _tag: "Isolated",
      name: "branch",
    })
    assert.deepStrictEqual(withPlacement(file, "Isolated").placement, { _tag: "Isolated" })
    assert.deepStrictEqual(withPlacement(file, "TargetBranch").placement, { _tag: "TargetBranch" })
  })

  it("keeps what an isolated placement already says when its name changes", () => {
    const file = {
      ...emptyFile(),
      placement: { _tag: "Isolated" as const, base: "main", name: "a" },
    }
    assert.deepStrictEqual(withPlacement(file, "Isolated", "b").placement, {
      _tag: "Isolated",
      base: "main",
      name: "b",
    })
    assert.deepStrictEqual(withPlacement(file, "Isolated").placement, {
      _tag: "Isolated",
      base: "main",
    })
  })

  it("needs no workspace: nothing is left of where it worked, and nothing comes back by itself", () => {
    const file: ScriptFile = {
      ...emptyFile(),
      workspaces: [{ repo: null, name: "api" }],
      bindings: [{ kind: "acme.issue", role: "issue", placement: { _tag: "TargetBranch" } }],
      placement: { _tag: "Isolated" },
    }
    const anywhere = withPlacement(file, "NoWorkspace")
    assert.deepStrictEqual(anywhere, {
      ...emptyFile(),
      bindings: [{ kind: "acme.issue", role: "issue" }],
      placement: { _tag: "NoWorkspace" },
    })
    assert.isUndefined(withPlacement(anywhere, "Here").placement)
  })

  it("names a script from words", () => {
    assert.strictEqual(slugOf("Ready for review !"), "ready-for-review")
    assert.strictEqual(slugOf("Naïve résumé"), "naive-resume")
  })

  it("carries a renamed input into what fills it and what is named after it", () => {
    const file: ScriptFile = {
      ...emptyFile(),
      inputs: [{ name: "branch", type: "branch", label: literal("Branch") }],
      bindings: [{ kind: "*", inputs: { branch: { from: "target", field: "branch" } } }],
      placement: { _tag: "Isolated", name: "branch" },
    }
    const renamed = withInputs(file, [{ name: "source", type: "branch", label: literal("Branch") }])
    assert.deepStrictEqual(renamed.bindings, [
      { kind: "*", inputs: { source: { from: "target", field: "branch" } } },
    ])
    assert.deepStrictEqual(renamed.placement, { _tag: "Isolated", name: "source" })
    assert.deepStrictEqual(withInputs(file, []).bindings, [{ kind: "*" }])
    // Its example too.
    const shown = { ...file, example: { branch: "main", old: 1 } }
    const source = [{ name: "source", type: "branch" as const, label: literal("Branch") }]
    assert.deepStrictEqual(withInputs(shown, source).example, { source: "main" })
    assert.notProperty(withInputs(shown, []), "example")
  })

  it("inserts how the default export reads an input", () => {
    assert.strictEqual(insertTextOf("iid"), "input.iid")
  })
})
