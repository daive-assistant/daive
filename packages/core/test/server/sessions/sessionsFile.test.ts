import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { SessionsFile, sessionsV1ToV2 } from "../../../src/server/sessions/index.ts"

/** What the skeleton's Daive wrote: a session of the skeleton's shape, and its spec. */
const V1 = {
  version: 1,
  sessions: [
    {
      session: {
        id: "s1",
        title: "Echo",
        cwd: "/tmp",
        status: "waiting",
        model: "claude-opus",
        permissionMode: "default",
        origin: null,
        createdAt: 1,
        updatedAt: 2,
        started: true,
        live: true,
        pending: [{ id: "r1", tool: "Bash", input: {}, title: null, reason: null, preview: null }],
        costUsd: 0.5,
      },
      spec: { cwd: "/tmp", title: "Echo" },
    },
  ],
}

describe("sessions.json v1 → v2", () => {
  it("gives each session the fields v2 added, no pending request, nothing parked", () => {
    const v2 = Schema.decodeUnknownSync(SessionsFile)(sessionsV1ToV2(V1))
    const [saved] = v2.sessions
    assert.strictEqual(saved?.session.id, "s1")
    assert.strictEqual(saved?.session.costUsd, 0.5)
    assert.strictEqual(saved?.session.workspace, null)
    assert.strictEqual(saved?.session.worktree, null)
    assert.deepStrictEqual(saved?.session.queued, [])
    assert.deepStrictEqual(saved?.session.pending, [])
    assert.deepStrictEqual(saved?.parked, [])
  })
})
