import { assert, describe, it } from "@effect/vitest"
import { copyIssues } from "../../i18n/index.ts"
import type { RunStatus } from "../runs/Run.ts"
import type { SessionStatusLook } from "../sessions/Session.ts"
import { WorkMessages, workKindKey, workStateKey } from "./messages.ts"
import { runWorkState, sessionWorkState, WorkKind, WorkState } from "./WorkState.ts"

describe("runWorkState", () => {
  it("follows the table of the work tree, status by status", () => {
    const table: ReadonlyArray<readonly [RunStatus, WorkState]> = [
      ["queued", "held"],
      ["preparing", "working"],
      ["running", "working"],
      ["waiting", "needsMe"],
      ["succeeded", "done"],
      ["failed", "failed"],
      ["cancelled", "stopped"],
      ["interrupted", "stopped"],
    ]
    for (const [status, state] of table) assert.strictEqual(runWorkState({ status }), state, status)
  })

  it("waits, not on me, when its wait is the world's", () => {
    assert.strictEqual(runWorkState({ status: "waiting", waitingForMe: false }), "waiting")
    assert.strictEqual(runWorkState({ status: "waiting", waitingForMe: true }), "needsMe")
  })

  it("waits when I paused it, and is stopped when a restart cut it", () => {
    assert.strictEqual(runWorkState({ status: "interrupted", paused: true }), "waiting")
    assert.strictEqual(runWorkState({ status: "interrupted", paused: false }), "stopped")
  })

  it("does not let a failed run that waits for me pass for one that asks", () => {
    assert.strictEqual(runWorkState({ status: "failed", waitingForMe: true }), "failed")
  })
})

describe("sessionWorkState", () => {
  it("follows the table of the work tree, look by look", () => {
    const table: ReadonlyArray<readonly [SessionStatusLook, WorkState]> = [
      ["new", "held"],
      ["running", "working"],
      ["waiting", "needsMe"],
      ["parked", "needsMe"],
      ["paused", "waiting"],
      ["asleep", "waiting"],
      ["idle", "done"],
      ["failed", "failed"],
      ["interrupted", "stopped"],
      ["stopped", "stopped"],
    ]
    for (const [look, state] of table) assert.strictEqual(sessionWorkState(look), state, look)
  })

  it("gives a session and a run that work the same state", () => {
    assert.strictEqual(sessionWorkState("running"), runWorkState({ status: "running" }))
    assert.strictEqual(sessionWorkState("waiting"), runWorkState({ status: "waiting" }))
  })
})

describe("WorkMessages", () => {
  it("has a word for every state and every kind", () => {
    const words = WorkMessages.messages.en as Readonly<Record<string, unknown>>
    for (const state of WorkState.literals) assert.isString(words[workStateKey(state)], state)
    for (const kind of WorkKind.literals) assert.isString(words[workKindKey(kind)], kind)
  })

  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(WorkMessages), [])
  })
})
