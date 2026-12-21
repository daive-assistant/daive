import type { SessionEdit } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { EMPTY_TRAIL, keepTrail, TRAIL_KEPT_MAX, type Trail } from "../src/runtime/marks.ts"
import { toEditorOf } from "../src/runtime/wire.ts"
import { TRAIL_MESSAGE_MAX, trailMessagesOf } from "../src/server/domain/trail.ts"
import { ToEditor } from "../src/shared/companion.ts"

const editOf = (n: number, after: string): SessionEdit => ({
  session: "s1",
  toolUse: `t${n}`,
  part: 0,
  seq: n,
  turn: 1 + Math.floor(n / 10),
  at: 1_000 + n,
  file: `/r/api/src/file${n % 7}.ts`,
  tool: "Edit",
  before: `old ${n}`,
  after,
  everywhere: false,
  created: false,
  why: { text: "The body is sent unsigned from one place.", said: "claude" },
})

/** 500 edits of 20 000 characters, some of them heavier once in UTF-8 and in JSON. */
const EDITS = Array.from({ length: 500 }, (_, n) =>
  editOf(n, (n % 3 === 0 ? 'é"\n' : "x").repeat(20_000).slice(0, 20_000)),
)

describe("the trail", () => {
  it("arrives whole, in lines of 512 KiB at most, reset on the first only", () => {
    const messages = trailMessagesOf("s1", "Sign the outgoing webhooks", EDITS, true)
    expect(messages.length).toBeGreaterThan(1)
    const encode = Schema.encodeSync(ToEditor)
    const arrived: Array<string> = []
    for (const [index, message] of messages.entries()) {
      const line = `${JSON.stringify(encode(message))}\n`
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(TRAIL_MESSAGE_MAX)
      const read = toEditorOf(line.trimEnd())
      if (read?._tag !== "Trail") return expect.fail("not a trail")
      expect(read.reset).toBe(index === 0)
      arrived.push(...read.edits.map((edit) => edit.toolUse))
    }
    expect(arrived).toEqual(EDITS.map((edit) => edit.toolUse))
  })

  it("says reset once even with nothing to send, and leaves out an edit too heavy alone", () => {
    expect(trailMessagesOf("s1", "t", [], true)).toEqual([
      { _tag: "Trail", session: "s1", title: "t", reset: true, edits: [] },
    ])
    expect(trailMessagesOf("s1", "t", [], false)).toEqual([])
    const heavy = { ...editOf(1, "a"), before: "b".repeat(TRAIL_MESSAGE_MAX) }
    const light = editOf(2, "a")
    expect(trailMessagesOf("s1", "t", [heavy, light], false).flatMap((m) => m.edits)).toEqual([
      light,
    ])
  })

  it("keeps 4 MB at most in a window, the oldest going first", () => {
    let trail: Trail = EMPTY_TRAIL
    for (const message of trailMessagesOf("s1", "Sign", EDITS, true)) {
      trail = keepTrail(trail, message)
      expect(trail.size).toBeLessThanOrEqual(TRAIL_KEPT_MAX)
    }
    const kept = trail.edits.map(({ edit }) => edit.toolUse)
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThan(EDITS.length)
    expect(kept).toEqual(EDITS.slice(EDITS.length - kept.length).map((edit) => edit.toolUse))
    expect(trail.titles).toEqual({ s1: "Sign" })
  })

  it("forgets a session's edits on its reset, and replaces an edit it has", () => {
    const first = keepTrail(EMPTY_TRAIL, {
      session: "s1",
      title: "Sign",
      reset: true,
      edits: [editOf(1, "a"), editOf(2, "b")],
    })
    const other = keepTrail(first, { session: "s2", title: "Other", reset: true, edits: [] })
    const again = keepTrail(other, {
      session: "s1",
      title: "Sign the webhooks",
      reset: true,
      edits: [editOf(2, "c")],
    })
    expect(again.edits.map(({ edit }) => [edit.toolUse, edit.after])).toEqual([["t2", "c"]])
    const replaced = keepTrail(first, {
      session: "s1",
      title: "Sign",
      reset: false,
      edits: [editOf(1, "z")],
    })
    expect(replaced.edits.map(({ edit }) => [edit.toolUse, edit.after])).toEqual([
      ["t1", "z"],
      ["t2", "b"],
    ])
  })
})
