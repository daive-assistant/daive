import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { SESSIONS_FILE_SPEC, SessionsFile } from "../../../src/server/sessions/index.ts"

/** A session as `sessions.json` v1 keeps it, with its spec and a parked request. */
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
        effort: null,
        permissionMode: "default",
        origin: null,
        run: null,
        workspace: null,
        worktree: null,
        result: null,
        readOutside: false,
        createdAt: 1,
        updatedAt: 2,
        started: true,
        live: false,
        pending: [],
        queued: [],
        costUsd: 0.5,
      },
      spec: { cwd: "/tmp", title: "Echo" },
      parked: [
        {
          id: "r1",
          tool: "Bash",
          input: { command: "ls" },
          title: null,
          reason: null,
          preview: null,
          parkedAt: 3,
        },
      ],
    },
  ],
}

describe("sessions.json", () => {
  it("starts at version 1, with nothing to migrate", () => {
    assert.strictEqual(SESSIONS_FILE_SPEC.version, 1)
    assert.isFalse("migrations" in SESSIONS_FILE_SPEC)
    assert.deepStrictEqual(Schema.decodeUnknownSync(SessionsFile)(SESSIONS_FILE_SPEC.empty), {
      version: 1,
      sessions: [],
    })
  })

  it("keeps a session, what it was opened with and what it parked", () => {
    const file = Schema.decodeUnknownSync(SessionsFile)(V1)
    const [saved] = file.sessions
    assert.strictEqual(saved?.session.id, "s1")
    assert.strictEqual(saved?.session.costUsd, 0.5)
    assert.strictEqual(saved?.spec.cwd, "/tmp")
    assert.strictEqual(saved?.parked[0]?.id, "r1")
    assert.strictEqual(saved?.session.lastWords, null)
  })

  it("reads back the Claude Code tools a session was opened with, none as none", () => {
    const decode = Schema.decodeUnknownSync(SessionsFile)
    const encode = Schema.encodeSync(SessionsFile)
    const [first] = V1.sessions
    const withTools = (builtinTools: ReadonlyArray<string> | undefined) => ({
      ...V1,
      sessions: [
        {
          ...first,
          spec: {
            ...first?.spec,
            ...(builtinTools === undefined ? {} : { builtinTools }),
          },
        },
      ],
    })
    for (const builtinTools of [[], ["Read", "Grep"], undefined]) {
      // Written as `sessions.json` keeps it, then read again as after a restart.
      const again = decode(JSON.parse(JSON.stringify(encode(decode(withTools(builtinTools))))))
      assert.deepStrictEqual(again.sessions[0]?.spec.builtinTools, builtinTools)
      assert.strictEqual(
        "builtinTools" in (again.sessions[0]?.spec ?? {}),
        builtinTools !== undefined,
      )
    }
  })

  it("refuses a version it does not know", () => {
    assert.throws(() => Schema.decodeUnknownSync(SessionsFile)({ ...V1, version: 2 }))
  })
})
