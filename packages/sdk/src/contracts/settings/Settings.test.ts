import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { literal } from "../values/Text.ts"
import {
  AUTOMATIONS_AT_ONCE,
  aloneHeldUntil,
  DEFAULT_AUTOMATIONS,
  DEFAULT_PREFERENCES,
  KEEP_RUNS_DAYS,
  Preferences,
  RUNS_AT_ONCE,
  SettingsField,
  settingsIssues,
} from "./Settings.ts"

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
    token: { state: tokenSet ? "set" : "unset", updatedAt: null, waiting: null, problem: null },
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
        token: { state: "closed", updatedAt: null, waiting: null, problem: null },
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

  it("reads preferences written before the runs and automations keys with their defaults", () => {
    const { runs: _runs, automations: _automations, ...before } = DEFAULT_PREFERENCES
    const read = Schema.decodeUnknownSync(Preferences)(before)
    assert.deepStrictEqual(read.runs, { keepDays: 30, atOnce: 4, paused: false })
    assert.deepStrictEqual(read.automations, {
      paused: false,
      perRuleDay: 10,
      perRun: 20,
      depth: 3,
      atOnce: 3,
      quotaYieldAt: 80,
      pausedUntil: null,
    })
    assert.deepStrictEqual(read.automations, DEFAULT_AUTOMATIONS)
  })

  it("holds what starts alone while paused, and until a hold to come, which expires by itself", () => {
    const now = 1_000
    assert.strictEqual(
      aloneHeldUntil({ paused: true, pausedUntil: null }, now),
      Number.POSITIVE_INFINITY,
    )
    assert.strictEqual(aloneHeldUntil({ paused: false, pausedUntil: 5_000 }, now), 5_000)
    assert.isNull(aloneHeldUntil({ paused: false, pausedUntil: now }, now))
    assert.isNull(aloneHeldUntil({ paused: false, pausedUntil: null }, now))
  })

  it("gives a guardrail a file does not name its default, and keeps the others", () => {
    const read = Schema.decodeUnknownSync(Preferences)({
      ...DEFAULT_PREFERENCES,
      runs: {},
      automations: { paused: true, perRuleDay: 4 },
    })
    assert.deepStrictEqual(read.runs, {
      keepDays: KEEP_RUNS_DAYS.default,
      atOnce: RUNS_AT_ONCE.default,
      paused: false,
    })
    assert.deepStrictEqual(read.automations, {
      ...DEFAULT_AUTOMATIONS,
      paused: true,
      perRuleDay: 4,
    })
  })

  it("keeps the guardrails and the days within their bounds", () => {
    const takes = (patch: Record<string, unknown>) =>
      Schema.decodeUnknownOption(Preferences)({ ...DEFAULT_PREFERENCES, ...patch })._tag === "Some"
    const automations = (patch: Record<string, unknown>) =>
      takes({ automations: { ...DEFAULT_AUTOMATIONS, ...patch } })
    assert.isTrue(automations({ atOnce: AUTOMATIONS_AT_ONCE.max, depth: 5, perRun: 100 }))
    assert.isFalse(automations({ atOnce: AUTOMATIONS_AT_ONCE.max + 1 }))
    assert.isFalse(automations({ atOnce: 0 }))
    assert.isFalse(automations({ depth: 6 }))
    assert.isFalse(automations({ perRuleDay: 1.5 }))
    assert.isFalse(automations({ perRun: 101 }))
    assert.isFalse(automations({ paused: "yes" }))
    assert.isTrue(takes({ runs: { keepDays: KEEP_RUNS_DAYS.max } }))
    assert.isFalse(takes({ runs: { keepDays: 0 } }))
    assert.isFalse(takes({ runs: { keepDays: KEEP_RUNS_DAYS.max + 1 } }))
    assert.isTrue(takes({ runs: { atOnce: RUNS_AT_ONCE.max, paused: true } }))
    assert.isFalse(takes({ runs: { atOnce: 0 } }))
    assert.isFalse(takes({ runs: { atOnce: RUNS_AT_ONCE.max + 1 } }))
  })
})
