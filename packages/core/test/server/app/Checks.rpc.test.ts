import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  type ActionDef,
  type CatalogSnapshot,
  type Checks,
  type LaunchRequest,
  literal,
  NO_CHOICES,
  plan,
  type Run,
  type RunChecks,
  type RunChecksEvent,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Redacted, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Redactor } from "../../../src/server/platform/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { Secrets } from "../../../src/server/settings/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git and real commands on a real repository: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** The core's client, as the web interface holds it. */
type Client = Effect.Success<typeof coreClient>

/** What a test gets: the client, the workspace `api` and its folder, Daive's home. */
interface Ctx {
  readonly client: Client
  readonly workspace: string
  readonly folder: string
  readonly home: string
}

/** A home whose person's folder holds the repository `api`, and its folder's path there. */
const homeWithRepo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-checks-" }))
  const home = `${root}/home`
  yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
  yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
  return home
})

/** The workspace `api` added by the app at hand: its id and its folder. */
const addApi = Effect.gen(function* () {
  const client = yield* coreClient
  const { id } = yield* client.AddWorkspace({ path: "~/api" })
  const all: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces(), (it) =>
    it.some((one) => one.id === id),
  )
  return { client, workspace: id, folder: all.find((one) => one.id === id)?.path ?? "" }
})

/** The real app on a temporary home, its Claude Code scripted, the repository `api` added. */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const home = yield* homeWithRepo
    return yield* Effect.gen(function* () {
      return yield* test({ ...(yield* addApi), home })
    }).pipe(Effect.provide(TestApp({ home })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** An action of the kind `probe`: its checks, and what its body does. */
interface Probe {
  readonly checks: Checks
  readonly body?: ActionKind["start"]
}

/**
 * Registers the kind `probe` as a plugin's layer would: one action per entry of `probes`, on a
 * workspace, with its checks. Gives how many times a body was started, by action.
 */
const registerProbes = (probes: Readonly<Record<string, Probe>>) =>
  Effect.gen(function* () {
    const started = new Map<string, number>()
    yield* (yield* Catalog).registerActionKind("probe", {
      kind: "probe",
      label: literal("Probe"),
      dryRuns: true,
      definitions: Stream.concat(
        Stream.make(
          Object.entries(probes).map(
            ([name, probe]): ActionDef => ({
              name,
              label: literal(name),
              description: literal(name),
              inputs: [],
              outputs: [],
              bindings: [{ kind: WORKSPACE_KIND }],
              effects: "local",
              issues: [],
              checks: probe.checks,
            }),
          ),
        ),
        Stream.never,
      ),
      start: (scope) =>
        Effect.gen(function* () {
          const name = scope.run.subject.name
          started.set(name, (started.get(name) ?? 0) + 1)
          yield* probes[name]?.body?.(scope) ?? Effect.void
        }),
    })
    return started
  })

/** Launches `probe:<name>` on the workspace as the dialog would: its run's id. */
const launch = (workspace: string, name: string, shadow = false) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject = { kind: "probe", name }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(client.WatchWorkspaces()),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const request: LaunchRequest = shadow ? { ...planned.request, shadow: true } : planned.request
    return (yield* client.Launch({ request })).run.id
  })

/** The run `id` once `when` holds of it. */
const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), when).pipe(Effect.timeout("20 seconds")),
  )

const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"

/** What the checks of the run `id` kept, as `WatchRunChecks` first sends it. */
const keptOf = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const event = yield* first(client.WatchRunChecks({ run: id }))
    return event._tag === "Kept" ? event.checks : null
  })

/** A check named `name` that runs `run`. */
const check = (run: string, more: { readonly timeout?: number } = {}): Checks => ({
  commands: [{ name: "test", run, ...more }],
})

describe("the checks of a run", () => {
  it.live("pass, fail on an exit code and name a command not found, in the run's folder", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        yield* registerProbes({
          passes: {
            checks: { commands: [{ name: "here", run: 'test "$PWD" = "$(pwd -P)" && pwd' }] },
          },
          fails: {
            checks: {
              commands: [
                { name: "test", run: "echo broken >&2; exit 3" },
                { name: "types", run: "true" },
              ],
            },
          },
          missing: { checks: check("nope-not-here") },
        })
        const passes = yield* launch(workspace, "passes")
        const passed = yield* runWhen(passes, ended)
        assert.deepStrictEqual(
          [passed.status, passed.checked?.state, passed.checked?.current, passed.error],
          ["succeeded", "passed", null, null],
        )
        const kept = yield* keptOf(passes)
        assert.strictEqual(kept?.rounds.length, 1)
        assert.deepStrictEqual(kept?.rounds[0]?.attempts[0]?.end, { _tag: "Exited", code: 0 })
        assert.strictEqual(kept?.rounds[0]?.attempts[0]?.stdout.trim(), folder)

        // Every command runs, in order; the run fails, naming those that did not pass.
        const fails = yield* launch(workspace, "fails")
        const failed = yield* runWhen(fails, ended)
        assert.deepStrictEqual(
          [failed.status, failed.checked?.state, keyOf(failed.error)],
          ["failed", "failed", "core.checks.runFailed"],
        )
        assert.deepStrictEqual(failed.error, {
          key: "core.checks.runFailed",
          params: { names: "test" },
        })
        const round = (yield* keptOf(fails))?.rounds[0]
        assert.deepStrictEqual(
          round?.attempts.map((one) => [one.name, one.end, one.stderr.trim()]),
          [
            ["test", { _tag: "Exited", code: 3 }, "broken"],
            ["types", { _tag: "Exited", code: 0 }, ""],
          ],
        )
        assert.strictEqual(round?.state, "failed")

        const missing = yield* launch(workspace, "missing")
        const notFound = yield* runWhen(missing, ended)
        assert.strictEqual(notFound.status, "failed")
        assert.deepStrictEqual((yield* keptOf(missing))?.rounds[0]?.attempts[0]?.end, {
          _tag: "Exited",
          code: 127,
        })
        // The log says how each command ended, never what it printed.
        const client = yield* coreClient
        const logged = yield* first(client.WatchRunLog({ id: fails, from: 0 }), (chunk) =>
          chunk.text.includes("check types"),
        ).pipe(Effect.timeout("10 seconds"))
        assert.include(logged.text, "[daive] check test: exit 3 after")
        assert.notInclude(logged.text, "broken")
      }),
    ),
  )

  it.live("stop a command past its timeout, and with the run when I stop it", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        yield* registerProbes({
          slow: { checks: check("sleep 30", { timeout: 1 }) },
          stopped: { checks: check("echo $$ > check.pid; exec sleep 30") },
        })
        const begun = Date.now()
        const slow = yield* launch(workspace, "slow")
        const timedOut = yield* runWhen(slow, ended)
        assert.isBelow(Date.now() - begun, 10_000)
        assert.strictEqual(timedOut.status, "failed")
        assert.deepStrictEqual((yield* keptOf(slow))?.rounds[0]?.attempts[0]?.end, {
          _tag: "TimedOut",
          seconds: 1,
        })

        const client = yield* coreClient
        const stopped = yield* launch(workspace, "stopped")
        const checking = yield* runWhen(stopped, (run) => run.checked?.current?.name === "test")
        assert.deepStrictEqual([checking.status, checking.checked?.state], ["running", "checking"])
        const pid = Number(
          (yield* eventually(
            Effect.sync(() =>
              existsSync(`${folder}/check.pid`) ? readFileSync(`${folder}/check.pid`, "utf8") : "",
            ),
            (text) => text.trim() !== "",
          )).trim(),
        )
        const alive = () => {
          try {
            process.kill(pid, 0)
            return true
          } catch {
            return false
          }
        }
        assert.isTrue(alive())
        yield* client.StopRun({ id: stopped })
        const cancelled = yield* runWhen(stopped, (run) => run.status === "cancelled")
        // Its state stays as it was: the page reads the run's status.
        assert.strictEqual(cancelled.checked?.state, "checking")
        yield* eventually(Effect.sync(alive), (still) => !still)
        assert.isFalse(alive())
      }),
    ),
  )

  it.live("check again a failed run on the folder as it is now, never its body", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const started = yield* registerProbes({ fix: { checks: check("test -f fixed") } })
        const client = yield* coreClient
        const id = yield* launch(workspace, "fix")
        const failed = yield* runWhen(id, ended)
        assert.deepStrictEqual([failed.status, failed.checked?.state], ["failed", "failed"])

        yield* Effect.sync(() => writeFileSync(`${folder}/fixed`, ""))
        const resumed = yield* client.ResumeRun({ id })
        assert.strictEqual(resumed.status, "running")
        const passed = yield* runWhen(id, (run) => run.status === "succeeded")
        assert.deepStrictEqual([passed.checked?.state, passed.error], ["passed", null])
        assert.strictEqual(started.get("fix"), 1)
        const kept: RunChecks | null = yield* keptOf(id)
        assert.deepStrictEqual(
          kept?.rounds.map((round) => [round.n, round.state]),
          [
            [1, "failed"],
            [2, "passed"],
          ],
        )
        // A succeeded run is not checked again.
        const refused = yield* Effect.flip(client.ResumeRun({ id }))
        assert.strictEqual(
          refused._tag === "Refused" ? keyOf(refused.message) : null,
          "core.run.notResumable",
        )
      }),
    ),
  )

  it.live(
    "are skipped when Claude declared a failure, for a dry run, a run nobody launched, after text of others",
    () =>
      withApp(({ workspace }) =>
        Effect.gen(function* () {
          yield* registerProbes({
            declared: {
              checks: check("false"),
              body: (scope) => scope.result({ verdict: "failed", summary: "Gave up.", url: null }),
            },
            outside: { checks: check("false"), body: (scope) => scope.markOutside },
            alone: { checks: check("false") },
          })
          const declared = yield* runWhen(yield* launch(workspace, "declared"), ended)
          assert.deepStrictEqual(
            [declared.status, declared.checked?.state, keyOf(declared.checked?.why ?? null)],
            ["succeeded", "skipped", "core.checks.why.declaredFailed"],
          )
          // A dry run holds its writes: nothing to check.
          const dry = yield* runWhen(yield* launch(workspace, "alone", true), ended)
          assert.deepStrictEqual(
            [dry.status, dry.checked?.state, keyOf(dry.checked?.why ?? null)],
            ["succeeded", "skipped", "core.checks.why.dryRun"],
          )
          const outside = yield* runWhen(yield* launch(workspace, "outside"), ended)
          assert.deepStrictEqual(
            [outside.status, outside.checked?.state, keyOf(outside.checked?.why ?? null)],
            ["succeeded", "skipped", "core.checks.why.readOutside"],
          )
          const byTrigger = yield* (yield* Launcher).launchByTrigger("probe", {
            trigger: "test",
            subject: { kind: "probe", name: "alone" },
            targets: [{ kind: WORKSPACE_KIND, id: workspace }],
          })
          const alone = yield* runWhen(byTrigger.id, ended)
          assert.deepStrictEqual(
            [alone.status, alone.checked?.state, keyOf(alone.checked?.why ?? null)],
            ["succeeded", "skipped", "core.checks.why.notMine"],
          )
          // Nothing ran: nothing was kept.
          assert.isNull(yield* keptOf(alone.id))
        }),
      ),
  )

  it.live("keep a secret of the vault out of what they show, keep and log", () =>
    withApp(({ workspace, home }) =>
      Effect.gen(function* () {
        const secret = "s3cr3t-of-the-vault-1234"
        yield* (yield* Secrets).set("core", "token", Redacted.make(secret))
        const redactor = yield* Redactor
        yield* eventually(redactor.scrub(secret), (it) => it !== secret)
        yield* registerProbes({
          leaks: { checks: check(`echo ${secret}; sleep 1; echo ${secret} >&2; exit 1`) },
        })
        const client = yield* coreClient
        const id = yield* launch(workspace, "leaks")
        const seen: Array<RunChecksEvent> = []
        yield* client.WatchRunChecks({ run: id }).pipe(
          Stream.tap((event) => Effect.sync(() => seen.push(event))),
          Stream.takeUntil((event) => event._tag === "Kept" && event.checks !== null),
          Stream.runDrain,
          Effect.timeout("20 seconds"),
        )
        yield* runWhen(id, ended)
        assert.isTrue(seen.some((event) => event._tag === "Live"))
        const shown = JSON.stringify(seen)
        assert.notInclude(shown, secret)
        assert.include(shown, "•••")
        const file = yield* eventually(
          Effect.sync(() => {
            const path = `${home}/runs/${id}.checks.json`
            return existsSync(path) ? readFileSync(path, "utf8") : ""
          }),
          (text) => text !== "",
        )
        assert.notInclude(file, secret)
        assert.include(file, "•••")
        const log = readFileSync(`${home}/runs/${id}.log`, "utf8")
        assert.notInclude(log, secret)
      }),
    ),
  )
})

describe("the checks of a run across a restart of Daive", () => {
  it.live("a round cut by a restart is interrupted, then run anew on Resume, never the body", () =>
    Effect.gen(function* () {
      const home = yield* homeWithRepo
      const daive = TestApp({ home })
      const probes = { slow: { checks: check("test -f done || sleep 60") } }
      const { id, folder, before } = yield* Effect.gen(function* () {
        const { workspace, folder } = yield* addApi
        const started = yield* registerProbes(probes)
        const id = yield* launch(workspace, "slow")
        yield* runWhen(
          id,
          (run) => run.checked?.current !== null && run.checked?.current !== undefined,
        )
        return { id, folder, before: started.get("slow") }
      }).pipe(Effect.provide(daive), Effect.scoped)
      assert.strictEqual(before, 1)

      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const cut = yield* runWhen(id, (run) => run.status === "interrupted")
        assert.deepStrictEqual(
          [cut.checked?.state, keyOf(cut.error)],
          ["checking", "core.run.interruptedByRestart"],
        )
        const started = yield* registerProbes(probes)
        yield* Effect.sync(() => writeFileSync(`${folder}/done`, ""))
        yield* client.ResumeRun({ id })
        const passed = yield* runWhen(id, (run) => run.status === "succeeded")
        assert.strictEqual(passed.checked?.state, "passed")
        assert.isUndefined(started.get("slow"))
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
