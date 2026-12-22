import type { Workspace } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  chosen,
  documentOf,
  EMPTY_FORM,
  formIssues,
  formOfDocument,
  formOfInputs,
  type LoopForm,
  numberTyped,
  sameLoop,
  startIn,
  suggestedLabel,
} from "./form.ts"

const TESTS: LoopForm = {
  ...EMPTY_FORM,
  label: "Unit tests",
  goal: "Make the unit tests pass.",
  check: "sh check.sh",
  until: "# failed = 0",
  workspace: "shop",
}

const BOTH = { start: true, keep: true }
const fields = (form: LoopForm, to = BOTH) => formIssues(form, to).map((issue) => issue.field)

describe("formIssues", () => {
  it("names what an empty form misses, in the order of the page, and nothing of a whole one", () => {
    assert.deepStrictEqual(fields(EMPTY_FORM), ["label", "goal", "workspace", "check", "until"])
    assert.isTrue(formIssues(EMPTY_FORM, BOTH).every((issue) => issue.missing))
    assert.deepStrictEqual(fields(TESTS), [])
  })

  it("asks a name only to keep it, a folder only to start it", () => {
    const form = { ...TESTS, label: "", workspace: null }
    assert.deepStrictEqual(fields(form, { start: true, keep: false }), ["workspace"])
    assert.deepStrictEqual(fields(form, { start: false, keep: true }), ["label"])
  })

  it("asks no check of a watch, no number of a command that must succeed", () => {
    const bare = { ...TESTS, check: "", until: "" }
    assert.deepStrictEqual(fields({ ...bare, done: "watch" }), [])
    assert.deepStrictEqual(fields({ ...bare, done: "pass" }), ["check"])
  })

  it("says at once what is written wrong", () => {
    const issues = formIssues({ ...TESTS, until: "zero", rounds: 501 }, BOTH)
    assert.deepStrictEqual(
      issues.map(({ field, missing }) => [field, missing]),
      [
        ["until", false],
        ["rounds", false],
      ],
    )
  })
})

describe("the file a form gives", () => {
  it("leaves out what the way it is done does not use, and keeps it in the form", () => {
    const watch: LoopForm = { ...TESTS, done: "watch", rounds: null }
    assert.deepInclude(documentOf(watch), { check: null, until: null, rounds: 20 })
    assert.strictEqual(watch.check, "sh check.sh")
  })

  it("reads back as the same loop, wherever it starts", () => {
    assert.isTrue(sameLoop(formOfDocument(documentOf(TESTS), "elsewhere"), TESTS))
    assert.isFalse(sameLoop({ ...TESTS, isolated: true }, TESTS))
  })
})

describe("formOfInputs", () => {
  it("fills the form in with what a run had", () => {
    const form = formOfInputs(
      [
        { name: "goal", value: "Look at the deploy." },
        { name: "every", value: 5 },
        { name: "dollars", value: 2 },
        { name: "mode", value: "bypassPermissions" },
      ],
      "shop",
    )
    assert.deepInclude(form, { done: "watch", every: 5, dollars: 2, rounds: 20, workspace: "shop" })
    assert.strictEqual(form.mode, "acceptEdits")
  })
})

describe("chosen", () => {
  it("makes a number clicked in the output the goal", () => {
    const form = chosen({ ...TESTS, done: "pass", until: "" }, { until: "# failed = 0" })
    assert.deepInclude(form, { done: "number", until: "# failed = 0" })
  })
})

describe("numberTyped", () => {
  it("reads what I type, and never takes a word for a default", () => {
    assert.strictEqual(numberTyped(" "), null)
    assert.strictEqual(numberTyped("0,5"), 0.5)
    assert.strictEqual(numberTyped("0."), 0)
    const form = { ...TESTS, hours: numberTyped("many") }
    assert.deepStrictEqual(fields(form), ["hours"])
  })
})

describe("suggestedLabel", () => {
  it("is the first sentence of the goal", () => {
    assert.strictEqual(suggestedLabel("Make the tests pass. Fix the code."), "Make the tests pass")
    assert.strictEqual(suggestedLabel("Get v1.2 out\nthen rest"), "Get v1.2 out")
    assert.strictEqual(suggestedLabel(""), "")
  })
})

describe("a loop kept to some workspaces", () => {
  const all = ["api", "web"].map((id) => ({ id, name: id, remote: null }) as unknown as Workspace)
  const only = (name: string) => ({ workspaces: [{ repo: null, name }] })

  it("keeps them in its file, and is another loop without them", () => {
    const kept = { ...TESTS, ...only("web") }
    assert.deepStrictEqual(documentOf(kept).workspaces, kept.workspaces)
    assert.isTrue(sameLoop(formOfDocument(documentOf(kept), null), kept))
    assert.isFalse(sameLoop(kept, TESTS))
    assert.notProperty(documentOf(TESTS), "workspaces")
  })

  it("starts where I was, else in the only one it works in", () => {
    assert.strictEqual(startIn("api", {}, all), "api")
    assert.strictEqual(startIn("api", only("web"), all), "web")
    assert.isNull(startIn("api", only("gone"), all))
  })
})
