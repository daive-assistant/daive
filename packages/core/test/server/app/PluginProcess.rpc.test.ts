import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  type CatalogSnapshot,
  NO_CHOICES,
  plan,
  type Rule,
  type Run,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import type { RunBehind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { ISOLATED_GIT_IDENTITY } from "../../../src/server/platform/childEnvAllowList.ts"
import { isolatedUserHome } from "../../../src/server/platform/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { FIXTURE_PLUGINS, first } from "../../helpers.ts"
import { keptAlone } from "../../ruleKit.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git, a real process and a real app: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** The fake program the tests declare: appends its arguments to `<HOME>/cli-calls.jsonl`. */
const RECORD = join(import.meta.dirname, "..", "..", "fixtures", "clis", "record.mjs")

/** What macOS itself sets in a process it starts, whatever environment it was given. */
const SYSTEM_ADDED = ["__CF_USER_TEXT_ENCODING"]

/** The core's client, as the web interface holds it. */
type Client = Effect.Success<typeof coreClient>

/** What a test gets: the client, the workspace `api`, Daive's home. */
interface Ctx {
  readonly client: Client
  readonly workspace: string
  readonly home: string
}

/**
 * The real app on a temporary home with the plugin Spawner, and the repository `api` of the
 * person's home folder added as a workspace, on which its actions launch.
 */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-spawn-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* first(client.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
        all.some((one) => one.id === id),
      )
      return yield* test({ client, workspace: id, home })
    }).pipe(
      Effect.provide(
        TestApp({
          home,
          plugins: [join(FIXTURE_PLUGINS, "spawner")],
          clis: [{ name: "record", program: RECORD }],
        }),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const spawner = (name: string): Subject => ({ kind: "spawner", name })

/** Launches `spawner:<name>` on the workspace as the dialog would, planned as it plans. */
const launchAsMe = (ctx: Ctx, name: string) =>
  Effect.gen(function* () {
    const { client } = ctx
    const subject = spawner(name)
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: ctx.workspace }] })
    const workspaces: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces())
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* client.Launch({ request: planned.request })
    return run.id
  })

/** A rule of `owner` that launches `spawner:<name>`, as the firing engine hands it over. */
const ruleOf = (name: string, owner: string): Rule => ({
  id: "r-1",
  name: "Who",
  enabled: true,
  on: ["custom.ping"],
  where: {},
  subject: spawner(name),
  inputs: {},
  owner,
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: { at: 0, saw: null },
})

/** How many events the rules fired on: each launch is on an event of its own. */
let fired = 0

/** Launches `spawner:<name>` for a rule's firing on the workspace: released by me, or alone. */
const launchByRule = (ctx: Ctx, name: string, owner: string, released: boolean) =>
  Effect.gen(function* () {
    const launcher = yield* Launcher
    // A rule's run is one per event: the same event again would give the run it made.
    fired += 1
    // Alone, it leaves on a rule kept and let start alone, as the engine's rules are.
    const rule = released ? ruleOf(name, owner) : yield* keptAlone(ruleOf(name, owner))
    const run = yield* launcher.launchByRule(rule, {
      event: `e-${fired}`,
      depth: 1,
      target: { kind: WORKSPACE_KIND, id: ctx.workspace },
      ...(released ? { released: true } : {}),
    })
    return run.id
  })

/** Launches `spawner:<name>` on the workspace as Spawner's own trigger, alone. */
const launchByTrigger = (ctx: Ctx, name: string) =>
  Effect.gen(function* () {
    const launcher = yield* Launcher
    const run = yield* launcher.launchByTrigger("spawner", {
      trigger: "t-1",
      subject: spawner(name),
      targets: [{ kind: WORKSPACE_KIND, id: ctx.workspace }],
    })
    return run.id
  })

/** The run `id` once it ended. */
const ended = (ctx: Ctx, id: string) =>
  first(ctx.client.WatchRun({ id }), (run: Run) =>
    ["succeeded", "failed", "cancelled", "interrupted"].includes(run.status),
  ).pipe(Effect.timeout("20 seconds"))

/** The output `name` of the run `id` once it ended successfully. */
const outputOf = (ctx: Ctx, id: string, name: string) =>
  Effect.gen(function* () {
    const run = yield* ended(ctx, id)
    assert.strictEqual(run.status, "succeeded", run.error === null ? "" : JSON.stringify(run.error))
    return run.outputs[name]
  })

/** Who is behind a run of `parent` and behind its child `who`, as each said it. */
const parentAndChild = (ctx: Ctx, id: string) =>
  Effect.gen(function* () {
    const behind = yield* outputOf(ctx, id, "behind")
    const child = yield* outputOf(ctx, id, "child")
    const childBehind = yield* outputOf(ctx, String(child), "behind")
    return [behind, childBehind] as ReadonlyArray<RunBehind | undefined>
  })

describe("a plugin's process, targets and who is behind its runs", () => {
  it.live("starts a process with the isolated environment ChildEnv builds, and nothing else", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const printed = yield* outputOf(ctx, yield* launchAsMe(ctx, "spawn"), "env")
        const env = JSON.parse(String(printed)) as Readonly<Record<string, string>>
        assert.strictEqual(env.HOME, isolatedUserHome(ctx.home))
        assert.strictEqual(env.DAIVE_PROBE, "yes")
        const path = (env.PATH ?? "").split(":")
        assert.strictEqual(path[0], join(ctx.home, "bin"))
        // No real Claude Code on its way.
        assert.isFalse(path.some((folder) => existsSync(join(folder, "claude"))))
        // The server's own environment never reaches it: only the isolated base, what was given,
        // and what the system sets in every process it starts.
        const allowed = new Set([
          "PATH",
          "HOME",
          "LANG",
          "TZ",
          ...Object.keys(ISOLATED_GIT_IDENTITY),
          "DAIVE_PROBE",
          ...SYSTEM_ADDED,
        ])
        assert.isUndefined(env.TMPDIR)
        assert.deepStrictEqual(
          Object.keys(env).filter((name) => !allowed.has(name)),
          [],
        )
      }),
    ),
  )

  it.live("starts a fake program the test declares by its name, in the temporary home", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        const printed = yield* outputOf(ctx, yield* launchAsMe(ctx, "cli"), "printed")
        assert.strictEqual(printed, JSON.stringify(["from", "a plugin"]))
        assert.strictEqual(
          readFileSync(join(isolatedUserHome(ctx.home), "cli-calls.jsonl"), "utf8"),
          `${JSON.stringify(["from", "a plugin"])}\n`,
        )
        assert.isTrue(existsSync(join(ctx.home, "bin", "record")))
      }),
    ),
  )

  it.live("lists the targets the catalog holds of a kind, by its whole name", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        yield* first(
          ctx.client.WatchTargets({ refs: [{ kind: "spawner.box", id: "2" }] }),
          (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
        )
        const listed = yield* outputOf(ctx, yield* launchAsMe(ctx, "targets"), "targets")
        assert.deepStrictEqual(JSON.parse(String(listed)), {
          box: ["1", "2"],
          workspace: [ctx.workspace],
          ghost: [],
        })
      }),
    ),
  )

  it.live("tells a run's body who is behind it, and its child the same", () =>
    withApp((ctx) =>
      Effect.gen(function* () {
        // I launched it from the dialog, or released a rule's firing.
        assert.strictEqual(yield* outputOf(ctx, yield* launchAsMe(ctx, "who"), "behind"), "me")
        assert.strictEqual(
          yield* outputOf(ctx, yield* launchByRule(ctx, "who", "core", true), "behind"),
          "me",
        )
        // A rule I saved fired alone.
        assert.strictEqual(
          yield* outputOf(ctx, yield* launchByRule(ctx, "who", "core", false), "behind"),
          "rule",
        )
        // A plugin's trigger: nobody.
        assert.strictEqual(
          yield* outputOf(ctx, yield* launchByTrigger(ctx, "who"), "behind"),
          "nobody",
        )
        // A plugin's rule I let fire alone: the rule, as one of mine.
        assert.strictEqual(
          yield* outputOf(ctx, yield* launchByRule(ctx, "who", "spawner", false), "behind"),
          "rule",
        )

        // A step holds its parent's grant, narrowed: who is behind it does not change.
        assert.deepStrictEqual(yield* parentAndChild(ctx, yield* launchAsMe(ctx, "parent")), [
          "me",
          "me",
        ])
        assert.deepStrictEqual(
          yield* parentAndChild(ctx, yield* launchByRule(ctx, "parent", "core", false)),
          ["rule", "rule"],
        )
        assert.deepStrictEqual(yield* parentAndChild(ctx, yield* launchByTrigger(ctx, "parent")), [
          "nobody",
          "nobody",
        ])
      }),
    ),
  )
})
