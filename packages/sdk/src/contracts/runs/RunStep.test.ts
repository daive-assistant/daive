import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { literal } from "../values/Text.ts"
import { type RunStepHead, RunStepView, StepLine, stepProgressOf, stepViewsOf } from "./RunStep.ts"

const head = (key: string, more: Partial<RunStepHead> = {}): RunStepHead => ({
  key,
  parent: null,
  title: literal(key),
  detail: null,
  state: "working",
  run: null,
  startedAt: 1,
  endedAt: null,
  error: null,
  print: "p",
  keptFrom: null,
  costUsd: null,
  took: null,
  seen: { pipeline_sha: "abc" },
  ...more,
})

const roundTrip = <S extends Schema.Codec<unknown, unknown>>(schema: S, value: S["Type"]) =>
  Schema.decodeUnknownSync(schema)(
    JSON.parse(JSON.stringify(Schema.encodeSync(schema)(value))),
  ) as S["Type"]

describe("StepLine", () => {
  it("carries a head and values through JSON, as written", () => {
    const line = { v: 1 as const, key: "review", head: head("review") }
    assert.deepStrictEqual(roundTrip(StepLine, line), line)
    const values = {
      v: 1 as const,
      key: "review",
      values: { inputs: { text: { value: "hi", trust: "team" as const } } },
    }
    assert.deepStrictEqual(roundTrip(StepLine, values), values)
  })

  it("refuses a line of another version", () => {
    assert.throws(() =>
      Schema.decodeUnknownSync(StepLine)({ v: 2, key: "review", head: head("review") }),
    )
  })
})

describe("RunStepView", () => {
  it("carries a head with its id and progress through JSON", () => {
    const view = { ...head("each"), id: "each", progress: { done: 1, failed: 0, total: 2 } }
    assert.deepStrictEqual(roundTrip(RunStepView, view), view)
  })
})

describe("stepProgressOf", () => {
  const heads = [
    head("each"),
    head("each[0]", { state: "done" }),
    head("each[0].fix", { state: "done" }),
    head("each[1].fix", { state: "done" }),
    head("each[1].post", { state: "working" }),
    head("each[2].fix", { state: "failed" }),
    head("each[10].fix", { state: "skipped" }),
    head("eachother[0].fix", { state: "done" }),
    head("each[3]x", { state: "done" }),
  ]

  it("counts the items under a key, each by all of its heads", () => {
    assert.deepStrictEqual(stepProgressOf("each", heads), { done: 2, failed: 1, total: 4 })
    assert.isNull(stepProgressOf("each[0].fix", heads))
    assert.deepStrictEqual(stepProgressOf("eachother", heads), { done: 1, failed: 0, total: 1 })
  })

  it("reads nested items, and serves every head with its own", () => {
    const nested = [head("a[1].b[0].c", { state: "done" }), head("a[1].b[1].c")]
    assert.deepStrictEqual(stepProgressOf("a[1].b", nested), { done: 1, failed: 0, total: 2 })
    assert.deepStrictEqual(stepProgressOf("a", nested), { done: 0, failed: 0, total: 1 })
    const views = stepViewsOf(new Map(heads.map((it) => [it.key, it] as const)))
    assert.strictEqual(views.get("each")?.id, "each")
    assert.deepStrictEqual(views.get("each")?.progress, { done: 2, failed: 1, total: 4 })
  })
})
