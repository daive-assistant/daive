import { launchableOfAction } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  actionDefOfScript,
  emptyScriptFile,
  isScriptName,
  SCRIPT_KIND,
  SCRIPT_LIMITS,
  ScriptFile,
  type ScriptInfo,
  scriptModuleOf,
  timeoutOf,
} from "./script.ts"

const script: ScriptInfo = {
  name: "ready-for-review",
  file: {
    version: 1,
    description: "Marks the merge request ready.",
    inputs: [],
    outputs: [],
    bindings: [{ kind: "gitlab.merge_request" }],
    effects: "external",
  },
  digest: "abc",
  issues: [],
}

describe("a script's name", () => {
  it("is lower case, digits and dashes, so the types folder is never one", () => {
    assert.isTrue(isScriptName("ready-for-review"))
    assert.isTrue(isScriptName("2fa"))
    for (const name of [".types", "Ready", "-x", "", "a".repeat(65), "a_b"]) {
      assert.isFalse(isScriptName(name), name)
    }
  })
})

describe("script.json", () => {
  const decode = Schema.decodeUnknownExit(ScriptFile)

  it("decodes version 1, and a new script's file", () => {
    assert.isTrue(decode(script.file)._tag === "Success")
    assert.isTrue(decode(emptyScriptFile())._tag === "Success")
  })

  it("refuses another version and a timeout out of bounds", () => {
    assert.isTrue(decode({ ...script.file, version: 2 })._tag === "Failure")
    assert.isTrue(decode({ ...script.file, timeout: 0 })._tag === "Failure")
    assert.isTrue(decode({ ...script.file, timeout: 3601 })._tag === "Failure")
    assert.isTrue(decode({ ...script.file, timeout: 3600 })._tag === "Success")
  })

  it("times a run out after 120 s unless it says otherwise", () => {
    assert.strictEqual(timeoutOf(script.file), 120)
    assert.strictEqual(timeoutOf({ timeout: 30 }), 30)
  })
})

describe("actionDefOfScript", () => {
  it("labels it by title, else by name, and keeps its digest and issues", () => {
    const def = actionDefOfScript(script)
    assert.strictEqual(def.name, "ready-for-review")
    assert.deepStrictEqual(def.label, { literal: "ready-for-review" })
    assert.deepStrictEqual(def.description, { literal: "Marks the merge request ready." })
    assert.strictEqual(def.digest, "abc")
    assert.strictEqual(def.effects, "external")
    assert.isUndefined(def.placement)
    assert.isUndefined(def.button)
    assert.deepStrictEqual(
      actionDefOfScript({ ...script, file: { ...script.file, title: "Ready" } }).label,
      { literal: "Ready" },
    )
    assert.deepStrictEqual(
      actionDefOfScript({ ...script, file: { ...script.file, title: "  " } }).label,
      { literal: "ready-for-review" },
    )
  })

  it("says that its targets do not offer it, as its file does", () => {
    assert.isFalse("inMenus" in actionDefOfScript(script))
    assert.isFalse(
      actionDefOfScript({ ...script, file: { ...script.file, inMenus: false } }).inMenus,
    )
  })

  it("gives the core a launchable of the kind script, with its button and placement", () => {
    const launchable = launchableOfAction(
      SCRIPT_KIND,
      actionDefOfScript({
        ...script,
        file: {
          ...script.file,
          button: { label: "Ready", icon: "check" },
          placement: { _tag: "TargetBranch" },
        },
      }),
    )
    assert.deepStrictEqual(launchable.subject, { kind: "script", name: "ready-for-review" })
    assert.strictEqual(launchable.digest, "abc")
    assert.deepStrictEqual(launchable.button, { label: { literal: "Ready" }, icon: "check" })
    assert.deepStrictEqual(launchable.placement, { _tag: "TargetBranch" })
  })
})

describe("scriptModuleOf", () => {
  it("names a module by its id", () => {
    assert.strictEqual(scriptModuleOf("core"), "daive:core")
    assert.strictEqual(scriptModuleOf("gitlab"), "daive:gitlab")
  })
})

describe("the time a script's calls may hold", () => {
  it("is a day, and its longest run still fits in one timer of Node", () => {
    assert.strictEqual(SCRIPT_LIMITS.heldSecondsAtMost, 24 * 3_600)
    // `setTimeout` takes 2^31 - 1 ms at most: a longer delay fires at once.
    const longestCeilingMs =
      (SCRIPT_LIMITS.maxTimeoutSeconds + SCRIPT_LIMITS.heldSecondsAtMost) * 1000
    assert.isBelow(longestCeilingMs, 2 ** 31 - 1)
  })
})
