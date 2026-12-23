import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { literal } from "../values/Text.ts"
import {
  type ActionDef,
  type ButtonFile,
  buttonLookOf,
  effectiveBindings,
  KindBinding,
  launchableOfAction,
  parseSubjectKey,
  roleOf,
  Subject,
  subjectKey,
  withButtonFile,
  withInMenus,
} from "./Action.ts"
import { operationToolName } from "./Operation.ts"

const def: ActionDef = {
  name: "fix-ci",
  label: literal("Fix CI"),
  description: literal("Fixes the pipeline."),
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "local",
  issues: [{ code: "agent.instructions.empty" }],
}

describe("launchableOfAction", () => {
  it("digests the definition when the kind gives none, and adds the core's issues", () => {
    const launchable = launchableOfAction("agent", def, [{ code: "core.def.x" }])
    assert.deepStrictEqual(launchable.subject, { kind: "agent", name: "fix-ci" })
    assert.match(launchable.digest, /^[0-9a-f]{16}$/)
    assert.strictEqual(launchable.digest, launchableOfAction("agent", { ...def }).digest)
    assert.notStrictEqual(
      launchable.digest,
      launchableOfAction("agent", { ...def, effects: "read" }).digest,
    )
    assert.strictEqual(launchableOfAction("agent", { ...def, digest: "given" }).digest, "given")
    assert.deepStrictEqual(
      launchable.issues.map((issue) => issue.code),
      ["agent.instructions.empty", "core.def.x"],
    )
    assert.deepStrictEqual(launchable.placement, { _tag: "Here" })
    assert.isUndefined(launchable.button)
  })

  it("keeps the next-step button's look", () => {
    const button = { label: literal("Rebase"), icon: "git-branch" }
    assert.deepStrictEqual(launchableOfAction("agent", { ...def, button }).button, button)
  })

  it("keeps the session tools the action names, and nothing when it names none", () => {
    const tools = ["tools.submit_finding", "gitlab.post_review"]
    assert.deepStrictEqual(launchableOfAction("agent", { ...def, tools }).tools, tools)
    assert.isUndefined(launchableOfAction("agent", { ...def, tools: [] }).tools)
    assert.isUndefined(launchableOfAction("agent", def).tools)
  })

  it("says that its targets do not offer it, and nothing when they do", () => {
    const hidden = withInMenus(def, false)
    assert.isFalse(launchableOfAction("agent", hidden).inMenus)
    assert.isFalse("inMenus" in launchableOfAction("agent", { ...def, inMenus: true }))
    assert.deepStrictEqual(withInMenus(hidden, true), def)
  })
})

describe("the button of a file", () => {
  it("gives its look: the label as written, trimmed, and the icon; nothing when both are blank", () => {
    assert.deepStrictEqual(buttonLookOf({ label: "  Rebase ", icon: "git-branch" }), {
      label: literal("Rebase"),
      icon: "git-branch",
    })
    assert.deepStrictEqual(buttonLookOf({ icon: "rocket" }), { icon: "rocket" })
    assert.deepStrictEqual(buttonLookOf({ label: "Rebase", icon: "" }), {
      label: literal("Rebase"),
    })
    assert.isUndefined(buttonLookOf({ label: "  " }))
    assert.isUndefined(buttonLookOf(undefined))
  })

  it("shows its label and icon unless it says one alone", () => {
    assert.deepStrictEqual(buttonLookOf({ icon: "rocket", display: "icon" }), {
      icon: "rocket",
      display: "icon",
    })
    // ▶ alone, the action's name alone: what it shows is enough.
    assert.deepStrictEqual(buttonLookOf({ display: "icon" }), { display: "icon" })
    assert.deepStrictEqual(buttonLookOf({ label: " ", display: "label" }), { display: "label" })
    assert.deepStrictEqual(buttonLookOf({ label: "Rebase", display: "both" }), {
      label: literal("Rebase"),
    })
    assert.isUndefined(buttonLookOf({ display: "both" }))
  })

  it("keeps its color, trimmed, and none when blank", () => {
    assert.deepStrictEqual(buttonLookOf({ color: " sky " }), { color: "sky" })
    assert.deepStrictEqual(buttonLookOf({ icon: "rocket", color: "emerald", display: "icon" }), {
      icon: "rocket",
      color: "emerald",
      display: "icon",
    })
    assert.isUndefined(buttonLookOf({ color: "  " }))
  })

  it("is set as typed, and removed when it says nothing", () => {
    const file: { readonly description: string; readonly button?: ButtonFile } = {
      description: "x",
    }
    assert.deepStrictEqual(withButtonFile(file, { label: "Rebase " }), {
      description: "x",
      button: { label: "Rebase " },
    })
    const set = withButtonFile(file, { label: "Rebase", icon: "git-branch" })
    assert.deepStrictEqual(withButtonFile(set, { label: "Rebase" }), {
      description: "x",
      button: { label: "Rebase" },
    })
    assert.deepStrictEqual(withButtonFile(set, { label: " ", icon: "" }), { description: "x" })
    assert.deepStrictEqual(withButtonFile(set, { label: "Rebase", display: "label" }), {
      description: "x",
      button: { label: "Rebase", display: "label" },
    })
    assert.deepStrictEqual(withButtonFile(set, { label: "Rebase", display: "both" }), {
      description: "x",
      button: { label: "Rebase" },
    })
    assert.deepStrictEqual(withButtonFile(set, { display: "both" }), { description: "x" })
    // A color alone is a button of its own; no color, violet, says nothing.
    assert.deepStrictEqual(withButtonFile(file, { color: "amber" }), {
      description: "x",
      button: { color: "amber" },
    })
    assert.deepStrictEqual(withButtonFile(set, { label: "Rebase", color: "" }), {
      description: "x",
      button: { label: "Rebase" },
    })
  })
})

describe("bindings", () => {
  it("default to a workspace, role target", () => {
    assert.deepStrictEqual(effectiveBindings({ bindings: [] }), [{ kind: "workspace" }])
    assert.strictEqual(roleOf({ kind: "x" }), "target")
    assert.strictEqual(roleOf({ kind: "x", role: "mr" }), "mr")
  })

  it("of a kind to another's action say everything but the kind, which is its own", () => {
    const decode = Schema.decodeUnknownSync(KindBinding)
    const start: KindBinding = {
      action: { kind: "session", name: "isolated" },
      binding: { recommendAt: ["todo"], placement: { _tag: "Isolated", branch: "target" } },
    }
    assert.deepStrictEqual(decode(start), start)
    assert.isFalse("kind" in KindBinding.fields.binding.fields)
  })
})

describe("names", () => {
  it("of subjects and operation tools", () => {
    const subject = { kind: "agent", name: "fix-ci" }
    assert.strictEqual(subjectKey(subject), "agent:fix-ci")
    assert.deepStrictEqual(parseSubjectKey("agent:fix-ci"), subject)
    assert.isNull(parseSubjectKey("agent"))
    assert.isNull(parseSubjectKey(":fix-ci"))
    assert.isNull(parseSubjectKey("agent:"))
    // An action, and nothing else: a subject has no tag.
    assert.deepStrictEqual(Schema.decodeUnknownSync(Subject)(subject), subject)
    assert.throws(() => Schema.decodeUnknownSync(Subject)({ _tag: "Script", name: "rebase" }))
    assert.strictEqual(operationToolName("gitlab.post_comment"), "gitlab_post_comment")
    assert.strictEqual(operationToolName("my-plugin.read"), "my_plugin_read")
  })
})
