import { literal, type PluginSettingsState } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  blockingFields,
  changedValues,
  controlValue,
  draftIssues,
  EMPTY_DRAFT,
  fixedValueOf,
  isDirty,
  isFixed,
  issuesByField,
  pastedSecrets,
  shownValues,
  tabOf,
  valueIssues,
} from "./pluginForm.ts"

const UNSET = { set: false, hint: null, updatedAt: null }

const STATE: PluginSettingsState = {
  plugin: "tracker",
  fields: [
    {
      type: "text",
      name: "url",
      label: literal("Instance"),
      format: "url",
      required: true,
      section: literal("Connection"),
    },
    { type: "secret", name: "token", label: literal("Token"), required: true },
    { type: "number", name: "limit", label: literal("Limit"), min: 1, unit: literal("items") },
    { type: "toggle", name: "watch", label: literal("Watch"), default: false },
  ],
  values: { url: "https://tracker.test", watch: false },
  fixed: [],
  secrets: { token: UNSET },
  hasCheck: true,
  issues: [],
}

describe("the form of a plugin's tab", () => {
  it("sends only what changed, and counts a pasted secret as unsaved", () => {
    const draft = { values: { url: "https://tracker.test", limit: 20 }, secrets: { token: "  " } }
    assert.deepStrictEqual(changedValues(STATE, draft), { limit: 20 })
    assert.deepStrictEqual(shownValues(STATE, draft).limit, 20)
    assert.deepStrictEqual(pastedSecrets(draft), [])
    assert.isTrue(isDirty(STATE, draft))
    assert.isFalse(isDirty(STATE, { values: { watch: false }, secrets: {} }))
    assert.isTrue(isDirty(STATE, { values: {}, secrets: { token: "tok-x" } }))
    assert.isFalse(isDirty(STATE, EMPTY_DRAFT))
  })

  it("says what is wrong by field, once touched", () => {
    const draft = { values: { url: "ftp://nope", limit: 0 }, secrets: {} }
    assert.deepStrictEqual(draftIssues(STATE, draft, new Set(["url"])), {
      url: { key: "core.settings.url" },
    })
    assert.deepStrictEqual(
      Object.keys(draftIssues(STATE, draft, new Set(["url", "limit", "token"]))),
      ["url", "token", "limit"],
    )
  })

  it("names the fields that keep it from being tested: a required secret, until pasted", () => {
    assert.deepStrictEqual(blockingFields(STATE, EMPTY_DRAFT), [literal("Token")])
    assert.deepStrictEqual(blockingFields(STATE, { values: {}, secrets: { token: "tok-x" } }), [])
    assert.deepStrictEqual(
      blockingFields(
        { ...STATE, secrets: { token: { set: true, hint: "4f2a", updatedAt: 1 } } },
        EMPTY_DRAFT,
      ),
      [],
    )
  })

  it("keeps the first issue of each field", () => {
    assert.deepStrictEqual(
      issuesByField([
        { code: "core.settings.required", at: "url" },
        { code: "core.settings.url", at: "url" },
        { code: "core.settings.pluginSettingsRefused" },
      ]),
      { url: { key: "core.settings.required" } },
    )
  })

  it("finds a plugin's tab among those sent", () => {
    assert.strictEqual(tabOf([STATE], "tracker"), STATE)
    assert.isUndefined(tabOf([STATE], "other"))
  })
})

describe("a field the project fixes", () => {
  const FIXED: PluginSettingsState = {
    ...STATE,
    values: { url: "https://fixed.test", watch: true },
    fixed: ["url"],
  }

  it("is never sent nor judged, whatever was typed over it", () => {
    assert.isTrue(isFixed(FIXED, "url"))
    assert.isFalse(isFixed(FIXED, "limit"))
    const draft = { values: { url: "ftp://typed", limit: 3 }, secrets: {} }
    assert.deepStrictEqual(changedValues(FIXED, draft), { limit: 3 })
    assert.isFalse(isDirty(FIXED, { values: { url: "ftp://typed" }, secrets: {} }))
    assert.deepStrictEqual(valueIssues(FIXED, draft), {})
  })

  it("shows its value as words", () => {
    assert.strictEqual(fixedValueOf("https://fixed.test"), "https://fixed.test")
    assert.strictEqual(fixedValueOf(12), "12")
    assert.strictEqual(fixedValueOf(true), true)
    assert.strictEqual(fixedValueOf(["a", "b"]), "a, b")
    assert.isNull(fixedValueOf([]))
    assert.isNull(fixedValueOf(""))
    assert.isNull(fixedValueOf(null))
    assert.isNull(fixedValueOf(undefined))
  })
})

describe("the values of the form", () => {
  it("are what the server accepts", () => {
    assert.strictEqual(controlValue("x"), "x")
    assert.strictEqual(controlValue(3), 3)
    assert.strictEqual(controlValue(Number.NaN), null)
    assert.strictEqual(controlValue(undefined), null)
    assert.deepStrictEqual(controlValue(["a", 1, "b"]), ["a", "b"])
  })

  it("are kept from saving by a plain field only, never by an unset secret", () => {
    assert.deepStrictEqual(valueIssues(STATE, EMPTY_DRAFT), {})
    assert.deepStrictEqual(valueIssues(STATE, { values: { url: "" }, secrets: {} }), {
      url: { key: "core.settings.required" },
    })
  })
})
