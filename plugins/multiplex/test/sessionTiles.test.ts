import { assert, describe, it } from "@effect/vitest"
import { LINGER } from "../src/web/model/seats.ts"
import { sessionNode, sessionOfNode, sessionTileOf } from "../src/web/model/sessionTiles.ts"
import { askToRun, panelOrigin, sessionOf } from "./sessions.ts"

const NOW = 5_000

describe("a session as a tile", () => {
  it("gives none for a plugin's panel", () => {
    assert.isNull(sessionTileOf(sessionOf("author", { origin: panelOrigin }), NOW))
  })

  it("gives a session never started a done tile that says New, gone after LINGER", () => {
    const fresh = sessionOf("fresh", { started: false, status: "idle", createdAt: 1_000 })
    const tile = sessionTileOf(fresh, NOW)
    assert.strictEqual(tile?.state, "done")
    assert.strictEqual(tile?.endedAt, 1_000)
    assert.deepStrictEqual(tile?.word, { key: "multiplex.fresh" })
    assert.isNull(sessionTileOf(fresh, 1_000 + LINGER))
  })

  it("says needs me for a session that waits for my answer", () => {
    const asks = sessionOf("asks", { status: "waiting", pending: [askToRun("pnpm test")] })
    assert.strictEqual(sessionTileOf(asks, NOW)?.state, "needsMe")
  })

  it("says working for a turn under way, or tasks in the background, and has no end", () => {
    const turn = sessionTileOf(sessionOf("turn"), NOW)
    assert.strictEqual(turn?.state, "working")
    assert.isNull(turn?.endedAt)
    const background = sessionTileOf(sessionOf("bg", { status: "idle", background: 2 }), NOW)
    assert.strictEqual(background?.state, "working")
  })

  it("says done, failed or stopped once the turn ended, at its last change", () => {
    const states = (["idle", "failed", "interrupted"] as const).map((status) => {
      const tile = sessionTileOf(sessionOf(status, { status, updatedAt: 3_000 }), NOW)
      return [tile?.state, tile?.endedAt]
    })
    assert.deepStrictEqual(states, [
      ["done", 3_000],
      ["failed", 3_000],
      ["stopped", 3_000],
    ])
  })

  it("names every tile by its session, from when it was made, never idle", () => {
    const tile = sessionTileOf(sessionOf("abc", { createdAt: 1_234 }), NOW)
    assert.strictEqual(tile?.id, "session:abc")
    assert.strictEqual(tile?.startedAt, 1_234)
    assert.isNull(tile?.idleSince)
    assert.strictEqual(tile?.href, "/sessions/abc")
    assert.strictEqual(sessionOfNode(sessionNode("abc")), "abc")
    assert.isNull(sessionOfNode("run:abc"))
  })

  it("says waiting, with why, for a turn that waits for a place", () => {
    const awaits = sessionOf("late", {
      status: "idle",
      awaitsPlace: { since: 1_500, working: 6, atOnce: 6 },
    })
    const tile = sessionTileOf(awaits, NOW)
    assert.strictEqual(tile?.state, "waiting")
    assert.deepStrictEqual(tile?.why, { key: "core.sessions.tooManyProcesses", params: { max: 6 } })
  })

  it("names where it works: its folder, and its branch in a worktree", () => {
    const plain = sessionTileOf(sessionOf("plain"), NOW)
    assert.deepStrictEqual(plain?.detail, { literal: "api" })
    const isolated = sessionTileOf(
      sessionOf("isolated", {
        worktree: { path: "/work/api/.claude/worktrees/auth", branch: "feat/auth", owned: true },
      }),
      NOW,
    )
    assert.deepStrictEqual(isolated?.detail, { literal: "auth · feat/auth" })
  })
})
