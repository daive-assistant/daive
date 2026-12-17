import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { literal } from "../values/Text.ts"
import { DEFAULT_PREFERENCES, Preferences, SettingsField, settingsIssues } from "./Settings.ts"

const label = literal("Field")

const fields: ReadonlyArray<SettingsField> = [
  { type: "text", name: "host", label, required: true, format: "url" },
  { type: "text", name: "group", label, pattern: "^[a-z/]+$" },
  { type: "secret", name: "token", label, required: true },
  { type: "secret", name: "other", label },
  {
    type: "select",
    name: "scope",
    label,
    options: [
      { value: "mine", label },
      { value: "all", label },
    ],
    default: "mine",
  },
  { type: "toggle", name: "drafts", label, default: false },
  { type: "number", name: "pageSize", label, min: 1, max: 100 },
  { type: "number", name: "atLeast", label, min: 2 },
  { type: "list", name: "labels", label },
]

const codes = (
  values: Readonly<Record<string, Schema.Json>>,
  tokenSet = true,
): ReadonlyArray<string> =>
  settingsIssues(fields, values, {
    token: { set: tokenSet, hint: tokenSet ? "4f2a" : null, updatedAt: null },
  }).map((issue) => `${issue.at}:${issue.code}`)

describe("settingsIssues", () => {
  it("finds nothing in valid values", () => {
    assert.deepStrictEqual(
      codes({
        host: "https://git.example.com",
        group: "team/api",
        scope: "all",
        drafts: true,
        pageSize: 20,
        atLeast: 2,
        labels: ["a"],
      }),
      [],
    )
  })

  it("asks for required text and secrets only", () => {
    assert.deepStrictEqual(codes({ host: "  " }, false), [
      "host:core.settings.required",
      "token:core.settings.required",
    ])
  })

  it("checks url, pattern, option and range", () => {
    assert.deepStrictEqual(
      codes({ host: "git.example.com", group: "Team", scope: "some", pageSize: 101, atLeast: 1 }),
      [
        "host:core.settings.url",
        "group:core.settings.pattern",
        "scope:core.settings.option",
        "pageSize:core.settings.range",
        "atLeast:core.settings.min",
      ],
    )
  })

  it("refuses a value of the wrong JSON type", () => {
    assert.deepStrictEqual(
      codes({ host: "https://x.org", drafts: "yes", pageSize: "3", labels: [1] }),
      [
        "drafts:core.settings.invalid",
        "pageSize:core.settings.invalid",
        "labels:core.settings.invalid",
      ],
    )
  })

  it("gives the range bounds as params", () => {
    const [issue] = settingsIssues(
      fields,
      { host: "https://x.org", pageSize: 0 },
      {
        token: { set: true, hint: null, updatedAt: null },
      },
    )
    assert.deepStrictEqual(issue?.params, { min: 1, max: 100 })
  })

  it("refuses an item of a list of filters that is not one, with why", () => {
    const queries: SettingsField = {
      type: "list",
      name: "queries",
      label,
      grammar: { fields: [{ name: "author", type: "person" }] },
    }
    const issuesOf = (value: Schema.Json) =>
      settingsIssues([queries], { queries: value }, {}).map((issue) => [issue.at, issue.code])
    assert.deepStrictEqual(issuesOf(["author:@me", "NOT author:bob"]), [])
    assert.deepStrictEqual(issuesOf(["author:@me", "label:backend"]), [
      ["queries", "core.filters.error.field"],
    ])
    assert.deepStrictEqual(issuesOf(["author:@me AND"]), [["queries", "core.filters.error.end"]])
  })

  it("reads a list's grammar as data", () => {
    const field = Schema.decodeUnknownSync(SettingsField)({
      type: "list",
      name: "queries",
      label,
      grammar: { fields: [{ name: "stage", type: "choice", choices: ["ready"] }] },
    })
    assert.strictEqual(field.type === "list" ? field.grammar?.fields[0]?.name : null, "stage")
  })
})

describe("DEFAULT_PREFERENCES", () => {
  it("decodes as Preferences", () => {
    assert.deepStrictEqual(
      Schema.decodeUnknownSync(Preferences)(DEFAULT_PREFERENCES),
      DEFAULT_PREFERENCES,
    )
  })

  it("reads preferences written before the notifications key with nothing muted", () => {
    const { notifications: _later, ...before } = DEFAULT_PREFERENCES
    assert.deepStrictEqual(Schema.decodeUnknownSync(Preferences)(before).notifications, {
      browser: false,
      muted: [],
      unmuted: [],
    })
  })
})
