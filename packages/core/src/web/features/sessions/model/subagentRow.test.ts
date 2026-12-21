import { ToolResult, ToolUse } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { Item } from "./conversationModel.ts"
import { subagentRowOf } from "./subagentRow.ts"

const call = (result: ToolResult | null): Item => ({
  kind: "tool",
  seq: 2,
  use: new ToolUse({ id: "c1", tool: "Agent", input: {} }),
  result,
  request: null,
})
const user: Item = { kind: "user", seq: 5, text: "Go on." }
const end: Item = {
  kind: "end",
  seq: 4,
  error: null,
  costUsd: null,
  durationMs: null,
  tools: 0,
  stoppedAt: null,
}
const base = { allowed: true, task: null, call: "c1", items: [call(null)], live: true } as const

describe("where the call of a subagent stands", () => {
  it("is not run when I said no", () => {
    assert.deepStrictEqual(subagentRowOf({ ...base, allowed: false })._tag, "declined")
  })

  it("follows its task while the session knows it", () => {
    assert.deepStrictEqual(subagentRowOf({ ...base, task: { state: "working" } }), {
      _tag: "working",
      paused: false,
    })
    assert.deepStrictEqual(subagentRowOf({ ...base, task: { state: "paused" } }), {
      _tag: "working",
      paused: true,
    })
    assert.deepStrictEqual(subagentRowOf({ ...base, task: { state: "failed" } }), {
      _tag: "ended",
      state: "failed",
    })
  })

  it("is only started before Claude Code tells its task", () => {
    assert.deepStrictEqual(subagentRowOf(base), { _tag: "started" })
  })

  it("is cut when the process is gone, or the conversation went on, with no task", () => {
    assert.deepStrictEqual(subagentRowOf({ ...base, live: false }), { _tag: "cut" })
    assert.deepStrictEqual(subagentRowOf({ ...base, items: [call(null), end] }), { _tag: "cut" })
    assert.deepStrictEqual(subagentRowOf({ ...base, items: [call(null), user] }), { _tag: "cut" })
  })

  it("reads its answer once its task is forgotten, never as cut", () => {
    const answered = (isError: boolean) =>
      [call(new ToolResult({ id: "c1", isError, text: "" })), end] as const
    assert.deepStrictEqual(subagentRowOf({ ...base, live: false, items: answered(false) }), {
      _tag: "ended",
      state: "done",
    })
    assert.deepStrictEqual(subagentRowOf({ ...base, items: answered(true) }), {
      _tag: "ended",
      state: "failed",
    })
  })
})
