import { literal, type RunStepView, type Wait } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { withAsks } from "./asks.ts"

const head = (key: string, more: Partial<RunStepView> = {}): RunStepView => ({
  key,
  id: key,
  parent: null,
  title: literal(key),
  detail: null,
  state: "working",
  run: null,
  startedAt: 0,
  endedAt: null,
  error: null,
  print: "",
  keptFrom: null,
  costUsd: null,
  took: null,
  seen: null,
  progress: null,
  ...more,
})

const ask = (id: string, answered = false): Wait => ({
  _tag: "Ask",
  id: `ask:${id}`,
  since: 0,
  form: { title: literal("Go on?"), show: null, fields: [], choices: [] },
  answer: answered ? { choice: "yes", values: {} } : null,
})

const heads = new Map(
  [
    head("each"),
    head("each[0].ask"),
    head("each[1].ask"),
    head("review", { run: "run-child" }),
    head("fix", { run: "run-other" }),
  ].map((one) => [one.key, one] as const),
)
const stateOf = (waits: ReadonlyArray<Wait>, key: string) => withAsks(heads, waits).get(key)?.state

describe("the steps that wait for me", () => {
  it("are the ones whose question I have not answered, never another item's", () => {
    expect(stateOf([ask("each[0].ask")], "each[0].ask")).toBe("needsMe")
    expect(stateOf([ask("each[0].ask")], "each[1].ask")).toBe("working")
    expect(stateOf([ask("each[0].ask", true)], "each[0].ask")).toBe("working")
  })

  it("are the ones a question of the engine is about, whatever it asks", () => {
    expect(stateOf([ask("fix:target")], "fix")).toBe("needsMe")
  })

  it("are the ones whose own run waits for me", () => {
    const child: Wait = {
      _tag: "Child",
      id: "child",
      since: 0,
      run: "run-child",
      reason: literal("A question"),
    }
    expect(stateOf([child], "review")).toBe("needsMe")
    expect(stateOf([child], "fix")).toBe("working")
  })

  it("leaves the heads the very same when nothing waits", () => {
    expect(withAsks(heads, [])).toBe(heads)
  })
})
