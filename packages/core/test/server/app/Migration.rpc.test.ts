import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { CORE_RPC_PATH, ME_GRANT, type RunSummary, TriggerRpcs } from "@daive/sdk/contracts"
import { NodeServices, NodeSocket } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer } from "effect"
import { HttpServer } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { accessHeaders, coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"

/** A run as a Daive of version 1 kept it, ended a minute ago. */
const v1Run = (id: string, launchedBy: unknown, more: Record<string, unknown> = {}) => {
  const now = Date.now()
  return {
    id,
    subject: { kind: "session", name: "new" },
    digest: "d1",
    label: { literal: `Run ${id}` },
    targets: {},
    placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
    launchedBy,
    parent: null,
    attended: true,
    sessions: [],
    status: "succeeded",
    waits: [],
    waitingForMe: false,
    readOutside: false,
    result: null,
    produced: [],
    error: null,
    paused: false,
    abandoning: false,
    receipt: null,
    base: null,
    changed: null,
    exit: null,
    limit: null,
    usage: null,
    hold: null,
    claims: { folder: null, target: null, claude: false },
    group: null,
    createdAt: now - 120_000,
    startedAt: now - 110_000,
    endedAt: now - 60_000,
    updatedAt: now - 60_000,
    request: {
      subject: { kind: "session", name: "new" },
      targets: {},
      inputs: {},
      workspace: null,
      seen: "",
    },
    inputs: [],
    outputs: {},
    outputForm: null,
    declared: null,
    fromParent: null,
    page: null,
    ...more,
  }
}

/** A session as a Daive of version 1 kept it in `sessions.json`, with its spec. */
const v1Saved = (id: string, cwd: string, more: Record<string, unknown> = {}) => ({
  session: {
    id,
    title: `Session ${id}`,
    cwd,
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
    started: false,
    live: false,
    pending: [],
    queued: [],
    costUsd: 0,
    ...more,
  },
  spec: { cwd, title: `Session ${id}`, ...more },
  parked: [],
})

/** The automations over WebSocket, as the Automations page reads them. */
const triggersClient = Effect.gen(function* () {
  const address = yield* HttpServer.addressFormattedWith((it) => Effect.succeed(it))
  const access = yield* accessHeaders
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
          headers: { origin: address, ...access },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    ),
  )
  return yield* RpcClient.make(TriggerRpcs).pipe(Effect.provide(protocol))
})

/** A rule as a Daive of version 1 kept it: a new session on `custom.ping`. */
const v1Rule = (id: string, owner: string, mode: "auto" | "queue") => ({
  id,
  name: `Rule ${id}`,
  enabled: true,
  on: ["custom.ping"],
  where: {},
  subject: { kind: "session", name: "new" },
  inputs: {},
  mode,
  owner,
  since: 1,
  createdAt: 1,
  updatedAt: 2,
})

/** A firing as a Daive of version 1 kept it. */
const v1Firing = (rule: string, mode: "auto" | "queue") => {
  const now = Date.now()
  return {
    id: `core/${rule}@e-1`,
    owner: "core",
    rule,
    ruleName: `Rule ${rule}`,
    event: { id: "e-1", name: "custom.ping", at: now - 60_000 },
    target: null,
    root: null,
    depth: 1,
    subject: { kind: "session", name: "new" },
    mode,
    status: "queued",
    run: null,
    note: null,
    at: now - 60_000,
    settledAt: now - 60_000,
  }
}

/**
 * A home of version 1: four runs (mine, a rule's alone, a plugin's, a step of mine) and their
 * index; three sessions (mine, one a run nobody launched opened, one a run of mine opened);
 * three rules (mine alone, mine asking first, a plugin's that said alone) and two firings.
 */
const writeV1Home = (home: string) => {
  writeFileSync(
    join(home, "rules.json"),
    JSON.stringify({
      version: 1,
      rules: [
        v1Rule("alone", "core", "auto"),
        v1Rule("asks", "core", "queue"),
        v1Rule("theirs", "gitlab", "auto"),
      ],
      readUpTo: null,
    }),
  )
  writeFileSync(
    join(home, "firings.json"),
    JSON.stringify({
      version: 1,
      firings: [v1Firing("alone", "auto"), v1Firing("asks", "queue")],
    }),
  )
  const origin = { plugin: "core", kind: "run", href: "/runs/plugin" }
  writeFileSync(
    join(home, "sessions.json"),
    JSON.stringify({
      version: 1,
      sessions: [
        v1Saved("s-mine", home),
        v1Saved("s-alone", home, { origin, run: "plugin", unattended: true }),
        v1Saved("s-run", home, { origin, run: "mine" }),
      ],
    }),
  )
  const runs = [
    v1Run("mine", { _tag: "Me" }),
    v1Run("rule", { _tag: "Rule", rule: "core/r-1", event: "e-1", approved: true, depth: 1 }),
    v1Run(
      "plugin",
      { _tag: "Trigger", trigger: "gitlab/nightly", approved: false },
      { attended: false },
    ),
    v1Run("step", { _tag: "Run", run: "mine", step: "session#1" }, { parent: "mine" }),
  ]
  mkdirSync(join(home, "runs"), { recursive: true })
  for (const run of runs) {
    writeFileSync(join(home, "runs", `${run.id}.json`), JSON.stringify({ version: 1, run }))
  }
  writeFileSync(
    join(home, "runs.json"),
    JSON.stringify({
      version: 1,
      runs: runs.map((run) => ({
        id: run.id,
        subject: run.subject,
        targets: [],
        workspace: "api",
        branch: null,
        launchedBy: run.launchedBy,
        parent: run.parent,
        status: run.status,
        produced: [],
        at: run.updatedAt,
      })),
    }),
  )
}

describe("a home of version 1", () => {
  it.live(
    "opens: every run it kept is read, with the grant its file says, and nothing is set aside",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-v1-" })
        writeV1Home(home)

        yield* Effect.gen(function* () {
          const client = yield* coreClient
          const all = yield* first(client.WatchRuns({ limit: 10 }), (runs) => runs.length === 4)
          const byId = (id: string) => all.find((run: RunSummary) => run.id === id)
          assert.deepStrictEqual(byId("plugin")?.launchedBy, {
            _tag: "Trigger",
            trigger: "gitlab/nightly",
          })
          assert.deepStrictEqual(byId("rule")?.launchedBy, {
            _tag: "Rule",
            rule: "core/r-1",
            event: "e-1",
            depth: 1,
          })
          const grantOf = (id: string) =>
            Effect.map(first(client.WatchRun({ id })), (run) => run.grant)
          assert.deepStrictEqual(yield* grantOf("mine"), ME_GRANT)
          assert.deepStrictEqual(
            [(yield* grantOf("rule")).behind, (yield* grantOf("rule")).maxMode],
            ["rule", "auto"],
          )
          assert.strictEqual((yield* grantOf("plugin")).behind, "nobody")
          // The file alone cannot say I was behind a step: closed.
          assert.deepStrictEqual(
            [(yield* grantOf("step")).behind, (yield* grantOf("step")).gesture],
            ["rule", false],
          )

          // Its sessions, each with the grant its file says: a write from one a run nobody
          // launched opened is still refused, its run purged or not.
          const sessions = yield* first(client.WatchSessions(), (all) => all.length === 3)
          const behindOf = (id: string) => sessions.find((one) => one.id === id)?.grant.behind
          assert.deepStrictEqual(
            [behindOf("s-mine"), behindOf("s-alone"), behindOf("s-run")],
            ["me", "nobody", "rule"],
          )

          // Its rules: mine in `auto` still starts alone, the others ask first; its firings say
          // the words of now.
          const automations = yield* first(
            (yield* triggersClient).WatchAutomations(),
            (view) => view.rules.length === 3 && view.rules.every((one) => one.sight !== null),
          )
          assert.deepStrictEqual(
            automations.rules.map((one) => [one.id, one.standing, one.allowed]),
            [
              ["alone", "alone", { at: 2, saw: null }],
              ["asks", "ask", null],
              ["theirs", "ask", null],
            ],
          )
          // What waited for my go-ahead comes back as a run that waits for it, or is skipped when
          // it cannot: here its event is no longer kept.
          const settled = yield* first(
            (yield* triggersClient).WatchAutomations(),
            (view) =>
              view.firings.length === 2 && view.firings.every((one) => one.status === "skipped"),
          )
          assert.deepStrictEqual(
            settled.firings
              .map((one) => [one.rule, one.mode, keyOf(one.note)])
              .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
            [
              ["alone", "alone", "core.triggers.note.eventGone"],
              ["asks", "ask", "core.triggers.note.eventGone"],
            ],
          )
        }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)

        // Kept as version 3, nothing set aside any more.
        const firings = JSON.parse(readFileSync(join(home, "firings.json"), "utf8"))
        assert.deepStrictEqual([firings.version, firings.setAside], [3, []])

        const names = [...readdirSync(home), ...readdirSync(join(home, "runs"))]
        assert.include(names, "sessions.json")
        assert.include(names, "rules.json")
        assert.include(names, "firings.json")
        assert.isFalse(names.some((name) => name.includes("unreadable")))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )
})
