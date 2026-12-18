import { type Grant, ME_GRANT, ROOT } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Schema } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import {
  legacySessionGrant,
  SavedSession,
  SESSIONS_FILE_NAME,
  SESSIONS_FILE_SPEC,
  sessionsFileV1toV2,
} from "../../../src/server/sessions/index.ts"

const RULE: Grant = { ...ROOT, behind: "rule", maxMode: "auto", gesture: false }
const NOBODY: Grant = { ...ROOT, behind: "nobody", maxMode: "auto", gesture: false }
const AGENT_ORIGIN = { plugin: "core", kind: "run", href: "/runs/run-1" }

/** A session as `sessions.json` v1 kept it. */
const v1Session = (more: Record<string, unknown> = {}) => ({
  id: "s1",
  title: "Echo",
  cwd: "/tmp",
  status: "idle",
  model: null,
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
  costUsd: 0,
  ...more,
})

/** One saved session of v1: the session, its spec, nothing parked. */
const v1Saved = (session: Record<string, unknown> = {}, spec: Record<string, unknown> = {}) => ({
  session: v1Session(session),
  spec: { cwd: "/tmp", title: "Echo", ...spec },
  parked: [],
})

/** The one saved session of a v1 file holding `saved`, migrated. */
const migrated = (saved: unknown) => {
  const file = sessionsFileV1toV2({ version: 1, sessions: [saved] }) as {
    version: number
    sessions: ReadonlyArray<{ session: Record<string, unknown>; spec: Record<string, unknown> }>
  }
  const [one] = file.sessions
  if (one === undefined) throw new Error("no session")
  return one
}

describe("the grant of a session of version 1", () => {
  it("is nobody's when a run nobody launched opened it", () => {
    assert.deepStrictEqual(legacySessionGrant({ unattended: true, origin: AGENT_ORIGIN }), NOBODY)
    assert.deepStrictEqual(legacySessionGrant({ unattended: true }), NOBODY)
  })

  it("is mine when it has no origin: I opened it, a « New session » included", () => {
    assert.deepStrictEqual(legacySessionGrant({}), ME_GRANT)
    assert.deepStrictEqual(legacySessionGrant({ origin: null }), ME_GRANT)
    assert.deepStrictEqual(legacySessionGrant({ unattended: false }), ME_GRANT)
  })

  it("is the rule's when a run or a plugin opened it: the file alone does not say I was there", () => {
    assert.deepStrictEqual(legacySessionGrant({ origin: AGENT_ORIGIN }), RULE)
    assert.deepStrictEqual(
      legacySessionGrant({ origin: { plugin: "agents", kind: "author" } }),
      RULE,
    )
  })
})

describe("sessions.json, 1 → 2", () => {
  it("gives the session and its spec the same grant, and drops unattended from both", () => {
    const one = migrated(
      v1Saved(
        { origin: AGENT_ORIGIN, run: "run-1", unattended: true },
        { origin: AGENT_ORIGIN, run: "run-1", unattended: true },
      ),
    )
    assert.deepStrictEqual(one.session.grant, NOBODY)
    assert.deepStrictEqual(one.spec.grant, NOBODY)
    assert.notProperty(one.session, "unattended")
    assert.notProperty(one.spec, "unattended")
  })

  it("reads unattended on the spec when the session lost it", () => {
    assert.deepStrictEqual(migrated(v1Saved({}, { unattended: true })).session.grant, NOBODY)
  })

  it("reads the origin of the spec when the session has none", () => {
    const one = migrated(v1Saved({}, { origin: AGENT_ORIGIN }))
    assert.deepStrictEqual([one.session.grant, one.spec.grant], [RULE, RULE])
  })

  it("keeps a session I opened mine", () => {
    const one = migrated(v1Saved())
    assert.deepStrictEqual([one.session.grant, one.spec.grant], [ME_GRANT, ME_GRANT])
    assert.strictEqual(one.session.title, "Echo")
  })

  it("moves an empty file to version 2, and leaves what is not a file as it is", () => {
    assert.deepStrictEqual(sessionsFileV1toV2({ version: 1, sessions: [] }), {
      version: 2,
      sessions: [],
    })
    assert.strictEqual(sessionsFileV1toV2("nonsense"), "nonsense")
    assert.deepStrictEqual(migrated("nonsense"), "nonsense" as never)
  })

  it("decodes as version 2 keeps it", () => {
    const one = migrated(v1Saved({ origin: AGENT_ORIGIN }, { origin: AGENT_ORIGIN }))
    const saved = Schema.decodeUnknownSync(SavedSession)({ ...one, parked: [] })
    assert.deepStrictEqual(saved.session.grant, RULE)
    assert.deepStrictEqual(saved.spec.grant, RULE)
  })

  it.live("opens as version 2 through the home, nothing set aside", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sessions-v1-" })
      yield* fs.writeFileString(
        `${directory}/${SESSIONS_FILE_NAME}`,
        JSON.stringify({
          version: 1,
          sessions: [v1Saved({ unattended: true }, { unattended: true }), v1Saved()],
        }),
      )
      yield* Effect.gen(function* () {
        const home = yield* Home
        const file = yield* Effect.flatMap(
          home.file(SESSIONS_FILE_NAME, SESSIONS_FILE_SPEC),
          (f) => f.read,
        )
        assert.strictEqual(file.version, 2)
        assert.deepStrictEqual(
          file.sessions.map((saved) => saved.session.grant.behind),
          ["nobody", "me"],
        )
      }).pipe(Effect.provide(Home.layerAt(directory)))
      const names = yield* fs.readDirectory(directory)
      assert.isFalse(names.some((name) => name.includes("unreadable")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
