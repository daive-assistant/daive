import {
  PermissionAnswered,
  PermissionAsked,
  PermissionRequest,
  pluginMessageOf,
  SessionEntry,
  type SessionEvent,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { advanceFollow, type Follow, followFrom, followTurn, roundLabel } from "./follow.ts"

const MIN = 60_000

const entry = (at: number, event: SessionEvent): SessionEntry =>
  new SessionEntry({ seq: at, at, event })

const asked = (id: string) =>
  new PermissionAsked({
    request: new PermissionRequest({
      id,
      tool: "Bash",
      input: {},
      title: null,
      reason: null,
      preview: null,
    }),
  })

const answered = (id: string) => new PermissionAnswered({ requestId: id, allowed: true })

const finished = new TurnFinished({ error: null, costUsd: 0.5, durationMs: null })

const play = (from: Follow, entries: ReadonlyArray<SessionEntry>): Follow =>
  entries.reduce((state, one) => advanceFollow(state, one)[0], from)

describe("advanceFollow", () => {
  it("counts how long a round's turn waited for me, two requests at once counted once", () => {
    const state = play(followFrom(0, 0), [
      entry(1, new UserMessage({ text: pluginMessageOf("Round 1.", roundLabel(1)) })),
      entry(2 * MIN, asked("a")),
      entry(3 * MIN, asked("b")),
      entry(10 * MIN, answered("a")),
      entry(12 * MIN, answered("b")),
      entry(20 * MIN, asked("c")),
      // Still open when the turn ends: it waited until then.
      entry(25 * MIN, finished),
    ])
    expect(state.ended).toMatchObject({ n: 1, at: 25 * MIN, waitedMs: 10 * MIN + 5 * MIN })
    expect(state.asking).toBeNull()
    expect(state.waitedMs).toBe(0)
  })

  it("a request that waited when Daive started again waits from then", () => {
    const state = play(followTurn(followFrom(MIN, 0), 4, 2 * MIN), [
      entry(9 * MIN, answered("seen-before")),
      entry(11 * MIN, finished),
    ])
    expect(state.ended).toMatchObject({ n: 4, waitedMs: 7 * MIN })
  })
})
