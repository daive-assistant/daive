import { assert, describe, it } from "@effect/vitest"
import {
  claudeConfigDirOf,
  revisionOf,
} from "../../../src/server/settings/application/ClaudeSettings.ts"
import {
  failedLineOf,
  formatClaudeSettings,
  maskClaudeSettings,
  parseClaudeSettings,
  patchClaudeSettings,
  unmaskClaudeSettings,
} from "../../../src/server/settings/domain/claudeSettingsFile.ts"

const SECRET = "sk-ant-0123456789abcdef"

const withSecrets = {
  model: "opus",
  env: { DEBUG: "1", ANTHROPIC_API_KEY: SECRET, OTHER: "x", GITHUB_TOKEN: "ghp_abcdef123456" },
  hooks: { Stop: [] },
}

describe("claudeConfigDirOf", () => {
  it("takes CLAUDE_CONFIG_DIR, else .claude in HOME", () => {
    assert.strictEqual(claudeConfigDirOf({ CLAUDE_CONFIG_DIR: "/c", HOME: "/h" }), "/c")
    assert.strictEqual(claudeConfigDirOf({ HOME: "/h" }), "/h/.claude")
    assert.strictEqual(claudeConfigDirOf({ CLAUDE_CONFIG_DIR: "", HOME: "/h" }), "/h/.claude")
  })

  it("names no folder when the environment names neither, never the server's own home", () => {
    assert.isNull(claudeConfigDirOf({}))
    assert.isNull(claudeConfigDirOf({ CLAUDE_CONFIG_DIR: "", HOME: "" }))
  })
})

describe("parseClaudeSettings", () => {
  it("reads a missing file, an empty one and an object", () => {
    assert.deepStrictEqual(parseClaudeSettings(null), { _tag: "Missing" })
    assert.deepStrictEqual(parseClaudeSettings("  \n"), { _tag: "Present", document: {} })
    assert.deepStrictEqual(parseClaudeSettings('{"model":"opus"}'), {
      _tag: "Present",
      document: { model: "opus" },
    })
  })

  it("says where a broken file fails, and refuses a root that is not an object", () => {
    const broken = parseClaudeSettings('{\n  "model": "opus",\n  oops\n}')
    assert.strictEqual(broken._tag, "Broken")
    assert.strictEqual(broken._tag === "Broken" ? broken.line : null, 3)
    assert.deepStrictEqual(parseClaudeSettings("[1]"), {
      _tag: "Broken",
      line: null,
      notObject: true,
    })
  })

  it("reads the line from either form of the parser's message", () => {
    assert.strictEqual(failedLineOf("a\nb\nc", "Unexpected token (line 2 column 1)"), 2)
    assert.strictEqual(failedLineOf("ab\ncd", "Unexpected token in JSON at position 4"), 2)
    assert.strictEqual(failedLineOf("{\n", "Unexpected end of JSON input"), 2)
    assert.isNull(failedLineOf("{}", "something else"))
  })
})

describe("masking the secrets of env", () => {
  it("never shows a secret value, and names it", () => {
    const { shown, hidden } = maskClaudeSettings(withSecrets)
    assert.deepStrictEqual(hidden, ["ANTHROPIC_API_KEY", "GITHUB_TOKEN"])
    assert.deepStrictEqual(shown.env, { DEBUG: "1", OTHER: "x" })
    assert.notInclude(JSON.stringify(shown), SECRET)
    assert.strictEqual(shown.model, "opus")
  })

  it("shows no env when every variable is hidden", () => {
    const { shown, hidden } = maskClaudeSettings({ model: "opus", env: { MY_TOKEN: "abcdefgh" } })
    assert.deepStrictEqual(shown, { model: "opus" })
    assert.deepStrictEqual(hidden, ["MY_TOKEN"])
  })

  it("puts the hidden values back in their place when the document comes back", () => {
    const { shown } = maskClaudeSettings(withSecrets)
    const back = unmaskClaudeSettings({ ...shown, model: "sonnet" }, withSecrets, {})
    assert.deepStrictEqual(back, { ...withSecrets, model: "sonnet" })
    assert.deepStrictEqual(Object.keys(back.env as object), Object.keys(withSecrets.env))
  })

  it("replaces, removes and adds a secret only when asked", () => {
    const { shown } = maskClaudeSettings(withSecrets)
    const back = unmaskClaudeSettings(shown, withSecrets, {
      ANTHROPIC_API_KEY: "new-value-123",
      GITHUB_TOKEN: null,
      NEW_SECRET: "added-value-1",
    })
    assert.deepStrictEqual(back.env, {
      DEBUG: "1",
      ANTHROPIC_API_KEY: "new-value-123",
      OTHER: "x",
      NEW_SECRET: "added-value-1",
    })
  })

  it("keeps the secrets when the shown env is removed, and drops an env left empty", () => {
    const back = unmaskClaudeSettings({ model: "opus" }, withSecrets, {})
    assert.deepStrictEqual(back.env, {
      ANTHROPIC_API_KEY: SECRET,
      GITHUB_TOKEN: "ghp_abcdef123456",
    })
    const only = { env: { MY_TOKEN: "abcdefgh" } }
    assert.deepStrictEqual(unmaskClaudeSettings({}, only, { MY_TOKEN: null }), {})
  })
})

describe("patchClaudeSettings and formatClaudeSettings", () => {
  it("replaces top-level keys, removes on null, keeps the others", () => {
    assert.deepStrictEqual(
      patchClaudeSettings({ a: 1, b: { c: 2 }, unknown: true }, { a: 2, b: null }),
      { a: 2, unknown: true },
    )
  })

  it("writes two spaces and a final new line", () => {
    assert.strictEqual(formatClaudeSettings({ a: 1 }), '{\n  "a": 1\n}\n')
  })

  it("names a revision by the text, none for no file", () => {
    assert.isNull(revisionOf(null))
    assert.strictEqual(revisionOf("{}"), revisionOf("{}"))
    assert.notStrictEqual(revisionOf("{}"), revisionOf("{ }"))
  })
})
