import { type Grant, ME_GRANT, ROOT, RunIndexLine } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Schema } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { INDEX_SPEC, RUN_SPEC } from "../../../src/server/runs/application/RunStore.ts"
import {
  legacyRunGrant,
  runFileV1toV2,
  runsIndexV1toV2,
  runV1toV2,
} from "../../../src/server/runs/domain/runMigrations.ts"

/** A run as a Daive of version 1 kept it in `runs/<id>.json`. */
const v1Run = (patch: Record<string, unknown> = {}) => ({
  id: "run-1",
  subject: { kind: "agent", name: "fix-ci" },
  digest: "d1",
  label: { literal: "Fix the CI" },
  targets: { target: [{ kind: "gitlab.merge_request", id: "1:42", label: "team/api!42" }] },
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  attended: true,
  sessions: ["session-1"],
  status: "succeeded",
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: { verdict: "ok", summary: "Done", url: null },
  produced: [],
  error: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  exit: null,
  limit: null,
  usage: { costUsd: 0.1, durationMs: 1000, turns: 2 },
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  createdAt: 1,
  startedAt: 2,
  endedAt: 3,
  updatedAt: 3,
  request: {
    subject: { kind: "agent", name: "fix-ci" },
    targets: {},
    inputs: {},
    workspace: null,
    seen: "s",
  },
  inputs: [],
  outputs: {},
  outputForm: null,
  declared: null,
  fromParent: null,
  page: null,
  checks: null,
  ...patch,
})

const RULE_ALONE = {
  _tag: "Rule",
  rule: "core/r-1",
  event: "e-1",
  approved: true,
  depth: 1,
  name: "Ping",
}
const TRIGGER = { _tag: "Trigger", trigger: "gitlab/nightly", approved: false }
const STEP = { _tag: "Run", run: "run-0", step: "agent#1" }

/** A line of `runs.json` as a Daive of version 1 kept it. */
const v1Line = (launchedBy: unknown) => ({
  id: "run-1",
  subject: { kind: "agent", name: "fix-ci" },
  targets: [{ kind: "gitlab.merge_request", id: "1:42" }],
  workspace: "api",
  branch: null,
  launchedBy,
  parent: null,
  status: "succeeded",
  produced: [],
  at: 3,
})

describe("the grant of a run kept before grants were", () => {
  it("is nobody's when the run was not attended", () => {
    assert.deepStrictEqual(legacyRunGrant(v1Run({ attended: false, launchedBy: TRIGGER })), {
      ...ROOT,
      behind: "nobody",
      maxMode: "auto",
      gesture: false,
    })
    // A step of such a run too, whoever its parent's launcher was.
    assert.strictEqual(
      legacyRunGrant(v1Run({ attended: false, launchedBy: STEP, parent: "run-0" })).behind,
      "nobody",
    )
  })

  it("is mine, my gesture with it, when I launched it or released its firing", () => {
    assert.deepStrictEqual(legacyRunGrant(v1Run()), ME_GRANT)
    assert.deepStrictEqual(
      legacyRunGrant(v1Run({ launchedBy: { ...RULE_ALONE, released: true } })),
      ME_GRANT,
    )
  })

  it("is a rule's when a rule fired it alone, or when it is a step: the file alone cannot say", () => {
    const closed: Grant = { ...ROOT, behind: "rule", maxMode: "auto", gesture: false }
    assert.deepStrictEqual(legacyRunGrant(v1Run({ launchedBy: RULE_ALONE })), closed)
    assert.deepStrictEqual(legacyRunGrant(v1Run({ launchedBy: STEP, parent: "run-0" })), closed)
    // Nothing readable of who launched it: closed the same.
    assert.deepStrictEqual(legacyRunGrant(v1Run({ launchedBy: "?" })), closed)
  })
})

describe("a run file of version 1", () => {
  it("loses attended and approved, and gains its grant", () => {
    const migrated = runV1toV2(v1Run({ launchedBy: RULE_ALONE })) as Record<string, unknown>
    assert.notProperty(migrated, "attended")
    assert.deepStrictEqual(migrated.launchedBy, {
      _tag: "Rule",
      rule: "core/r-1",
      event: "e-1",
      depth: 1,
      name: "Ping",
    })
    assert.strictEqual((migrated.grant as { behind: string }).behind, "rule")
  })

  it("keeps an empty file empty, and its version moves to 2", () => {
    assert.deepStrictEqual(runFileV1toV2({ version: 1, run: null }), { version: 2, run: null })
  })

  it("lines of the index lose approved, and nothing else", () => {
    assert.deepStrictEqual(
      runsIndexV1toV2({ version: 1, runs: [v1Line(TRIGGER), v1Line({ _tag: "Me" })] }),
      {
        version: 2,
        runs: [v1Line({ _tag: "Trigger", trigger: "gitlab/nightly" }), v1Line({ _tag: "Me" })],
      },
    )
  })

  it.live("opens as version 2 through the home, every field read", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-runs-v1-" })
      yield* fs.makeDirectory(`${directory}/runs`)
      yield* fs.writeFileString(
        `${directory}/runs/run-1.json`,
        JSON.stringify({ version: 1, run: v1Run({ launchedBy: TRIGGER, attended: false }) }),
      )
      yield* fs.writeFileString(
        `${directory}/runs.json`,
        JSON.stringify({ version: 1, runs: [v1Line(TRIGGER)] }),
      )
      yield* Effect.gen(function* () {
        const home = yield* Home
        const { run } = yield* Effect.flatMap(home.file("runs/run-1.json", RUN_SPEC), (f) => f.read)
        assert.strictEqual(run?.grant.behind, "nobody")
        assert.deepStrictEqual(run?.launchedBy, { _tag: "Trigger", trigger: "gitlab/nightly" })
        assert.deepStrictEqual(run?.label, { literal: "Fix the CI" })
        const index = yield* Effect.flatMap(home.file("runs.json", INDEX_SPEC), (f) => f.read)
        assert.deepStrictEqual(
          index.runs.map((line) => line.launchedBy),
          [{ _tag: "Trigger", trigger: "gitlab/nightly" }],
        )
      }).pipe(Effect.provide(Home.layerAt(directory)))
      // Nothing was set aside.
      const names = yield* fs.readDirectory(directory)
      assert.isFalse(names.some((name) => name.includes("unreadable")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("an index of version 2", () => {
  it.live("stops a Daive of version 1, which neither sets it aside nor overwrites it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-runs-v2-" })
      const text = JSON.stringify({ version: 2, runs: [v1Line({ _tag: "Me" })] })
      yield* fs.writeFileString(`${directory}/runs.json`, text)
      // The spec of the index as a Daive of version 1 has it.
      const OLD_INDEX_SPEC = {
        schema: Schema.Struct({ version: Schema.Literal(1), runs: Schema.Array(RunIndexLine) }),
        version: 1,
        empty: { version: 1 as const, runs: [] },
      }
      const error = yield* Effect.flip(
        Effect.gen(function* () {
          return yield* (yield* Home).file("runs.json", OLD_INDEX_SPEC)
        }).pipe(Effect.provide(Home.layerAt(directory))),
      )
      assert.strictEqual(error._tag, "HomeFileTooNew")
      assert.strictEqual(yield* fs.readFileString(`${directory}/runs.json`), text)
      assert.deepStrictEqual(yield* fs.readDirectory(directory), ["runs.json"])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
