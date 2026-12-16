import { assert, describe, it } from "@effect/vitest"
import {
  matchesSearch,
  otherKeysOf,
  otherValueOf,
  patchAt,
  SETTINGS,
  switchOn,
  switchValue,
  tristateOf,
  tristateValue,
  valueAt,
} from "./claudeCatalog.ts"

describe("the catalog", () => {
  it("holds each key once", () => {
    const paths = SETTINGS.map((setting) => setting.path.join("."))
    assert.strictEqual(new Set(paths).size, paths.length)
  })
})

describe("a key", () => {
  const document = { model: "opus", permissions: { allow: ["Read"], disableAutoMode: "disable" } }

  it("is read at its path", () => {
    assert.strictEqual(valueAt(document, ["model"]), "opus")
    assert.strictEqual(valueAt(document, ["permissions", "disableAutoMode"]), "disable")
    assert.strictEqual(valueAt(document, ["permissions", "nope"]), undefined)
    assert.strictEqual(valueAt(document, ["model", "deeper"]), undefined)
  })

  it("is set or removed at the top", () => {
    assert.deepStrictEqual(patchAt(document, ["model"], "sonnet"), { model: "sonnet" })
    assert.deepStrictEqual(patchAt(document, ["model"], null), { model: null })
  })

  it("is set in a copy of its parent, whose other keys stay, an empty parent going", () => {
    assert.deepStrictEqual(patchAt(document, ["permissions", "denyInsteadOfPrompting"], true), {
      permissions: { allow: ["Read"], disableAutoMode: "disable", denyInsteadOfPrompting: true },
    })
    assert.deepStrictEqual(patchAt(document, ["permissions", "disableAutoMode"], null), {
      permissions: { allow: ["Read"] },
    })
    assert.deepStrictEqual(
      patchAt(
        { permissions: { disableAutoMode: "disable" } },
        ["permissions", "disableAutoMode"],
        null,
      ),
      { permissions: null },
    )
    assert.deepStrictEqual(patchAt({}, ["permissions", "additionalDirectories"], ["~/a"]), {
      permissions: { additionalDirectories: ["~/a"] },
    })
  })
})

describe("a switch", () => {
  const on = { kind: "switch", fallback: true } as const
  const inverted = { kind: "switch", fallback: false, inverted: true } as const

  it("shows the file's value, else Claude Code's default", () => {
    assert.isTrue(switchOn({}, on, ["promptSuggestionEnabled"]))
    assert.isFalse(switchOn({ promptSuggestionEnabled: false }, on, ["promptSuggestionEnabled"]))
  })

  it("writes nothing when it comes back to the default", () => {
    assert.strictEqual(switchValue(on, true), null)
    assert.strictEqual(switchValue(on, false), false)
  })

  it("inverted, shows on when the key is false", () => {
    assert.isTrue(switchOn({}, inverted, ["syntaxHighlightingDisabled"]))
    assert.isFalse(
      switchOn({ syntaxHighlightingDisabled: true }, inverted, ["syntaxHighlightingDisabled"]),
    )
    assert.strictEqual(switchValue(inverted, true), null)
    assert.strictEqual(switchValue(inverted, false), true)
  })

  it("with an unknown default, has three choices", () => {
    assert.strictEqual(tristateOf(undefined), "@default")
    assert.strictEqual(tristateOf(true), "on")
    assert.strictEqual(tristateOf(false), "off")
    assert.strictEqual(tristateValue("@default"), null)
    assert.strictEqual(tristateValue("off"), false)
  })
})

describe("the other keys", () => {
  it("are those no section shows, in the file's order", () => {
    assert.deepStrictEqual(
      otherKeysOf({
        $schema: "https://json.schemastore.org/claude-code-settings.json",
        skipWorkflowUsageWarning: true,
        model: "opus",
        permissions: {},
        enabledPlugins: { "a@b": true },
        statusLine: { type: "command", command: "x" },
      }),
      ["skipWorkflowUsageWarning", "enabledPlugins"],
    )
  })

  it("read as what they are", () => {
    assert.deepStrictEqual(otherValueOf(true), { _tag: "boolean", value: true })
    assert.deepStrictEqual(otherValueOf(["a", "b"]), { _tag: "list", count: 2 })
    assert.deepStrictEqual(otherValueOf({ a: 1 }), { _tag: "object", count: 1 })
    assert.deepStrictEqual(otherValueOf(null), { _tag: "null" })
  })
})

describe("the search", () => {
  it("finds every word, accents and case aside", () => {
    assert.isTrue(matchesSearch("reflexion resume", "Résumés de la réflexion"))
    assert.isTrue(matchesSearch("prompt", "Suggestions", "promptSuggestionEnabled"))
    assert.isFalse(matchesSearch("vim hooks", "Raccourcis", "editorMode vim"))
  })
})
