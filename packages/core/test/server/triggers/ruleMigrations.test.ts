import { assert, describe, it } from "@effect/vitest"
import {
  firingsFileV1toV2,
  firingsFileV2toV3,
  rulesFileV1toV2,
} from "../../../src/server/triggers/domain/ruleMigrations.ts"

/** A rule as `rules.json` v1 kept it. */
const v1Rule = (more: Record<string, unknown> = {}) => ({
  id: "fix-ci",
  name: "Fix red pipelines",
  enabled: true,
  on: ["gitlab.merge_request.pipelineFailed"],
  where: {},
  subject: { kind: "agent", name: "fix-ci" },
  inputs: {},
  mode: "auto",
  owner: "core",
  since: 10,
  createdAt: 10,
  updatedAt: 20,
  ...more,
})

const ruleOf = (rule: unknown) =>
  (
    rulesFileV1toV2({ version: 1, rules: [rule], readUpTo: null }) as {
      version: number
      rules: ReadonlyArray<Record<string, unknown>>
    }
  ).rules[0]

describe("rules.json, 1 → 2", () => {
  it("keeps my yes to a rule of mine in auto, given before Daive kept what I saw", () => {
    const rule = ruleOf(v1Rule())
    assert.deepStrictEqual(rule?.allowed, { at: 20, saw: null })
    assert.notProperty(rule, "mode")
  })

  it("lets a rule of mine in queue ask first", () => {
    assert.isNull(ruleOf(v1Rule({ mode: "queue" }))?.allowed)
  })

  it("lets a plugin's rule ask first, whatever mode it said", () => {
    assert.isNull(ruleOf(v1Rule({ owner: "gitlab" }))?.allowed)
  })

  it("moves the file to version 2, its cursor kept", () => {
    const cursor = { at: 5, id: "e-1" }
    assert.deepStrictEqual(rulesFileV1toV2({ version: 1, rules: [], readUpTo: cursor }), {
      version: 2,
      rules: [],
      readUpTo: cursor,
    })
  })
})

describe("firings.json, 1 → 2", () => {
  const modeOf = (mode: string) =>
    (
      firingsFileV1toV2({ version: 1, firings: [{ id: "f", mode }] }) as {
        firings: ReadonlyArray<{ mode: string }>
      }
    ).firings[0]?.mode

  it("says alone for auto, ask for queue", () => {
    assert.strictEqual(modeOf("auto"), "alone")
    assert.strictEqual(modeOf("queue"), "ask")
  })

  it("moves the file to version 2", () => {
    assert.deepStrictEqual(firingsFileV1toV2({ version: 1, firings: [] }), {
      version: 2,
      firings: [],
    })
  })
})

describe("firings.json, 2 → 3", () => {
  it("sets aside what waited for my go-ahead, still to launch, and keeps the rest", () => {
    const launched = { id: "a", status: "launched", run: "run-a" }
    const waited = { id: "b", status: "queued", run: null, note: null }
    assert.deepStrictEqual(firingsFileV2toV3({ version: 2, firings: [launched, waited] }), {
      version: 3,
      firings: [launched],
      setAside: [{ id: "b", status: "launching", run: null, note: null }],
    })
  })
})
