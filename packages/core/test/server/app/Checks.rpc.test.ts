import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  type ActionDef,
  type CatalogSnapshot,
  type Checks,
  CORE_SOURCE,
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
import { type ActionKind, RunFailed, type RunScope } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Redacted, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Redactor } from "../../../src/server/platform/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { git, makeRepo } from "../workspaces/repos.ts"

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

/** An action of the kind `probe`: its checks, what its body does, and what its repair does. */
interface Probe {
  readonly checks: Checks
  readonly body?: ActionKind["start"]
  readonly repair?: NonNullable<ActionKind["repair"]>
}

/** What the kind `probe` was asked: its bodies started, its repairs and their messages, by action. */
interface Asked {
  readonly started: Map<string, number>
  readonly repaired: Map<string, ReadonlyArray<string>>
  readonly resumed: Map<string, number>
}

/**
 * Registers the kind `probe` as a plugin's layer would: one action per entry of `probes`, on a
 * workspace, with its checks; it repairs, and resumes when `resumes`. Gives how many times a body
 * was started, by action (`Map` for the tests that count only that).
 */
const registerProbes = (probes: Readonly<Record<string, Probe>>, options?: { resumes?: boolean }) =>
  Effect.map(registerProbesAsked(probes, options), (asked) => asked.started)

/** `registerProbes`, giving all its kind was asked. */
const registerProbesAsked = (
  probes: Readonly<Record<string, Probe>>,
  options?: { resumes?: boolean },
) =>
  Effect.gen(function* () {
    const started = new Map<string, number>()
    const repaired = new Map<string, ReadonlyArray<string>>()
    const resumed = new Map<string, number>()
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
      repair: (scope, message) =>
        Effect.gen(function* () {
          const name = scope.run.subject.name
          repaired.set(name, [...(repaired.get(name) ?? []), message])
          yield* probes[name]?.repair?.(scope, message) ?? Effect.void
        }),
      ...(options?.resumes === true
        ? {
            resume: (scope: RunScope) =>
              Effect.sync(() => {
                const name = scope.run.subject.name
                resumed.set(name, (resumed.get(name) ?? 0) + 1)
              }),
          }
        : {}),
    })
    return { started, repaired, resumed } satisfies Asked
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
        // Its one repair changed nothing: its second round failed too. The third passed, not
        // right after the repair: `passed`, never `repaired`.
        assert.deepStrictEqual(
          kept?.rounds.map((round) => [round.n, round.state]),
          [
            [1, "failed"],
            [2, "failed"],
            [3, "passed"],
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

  it.live("are skipped when Claude declared a failure, for a dry run, and when I say no", () =>
    withApp(({ workspace }) =>
      Effect.gen(function* () {
        const client = yield* coreClient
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
        // After text of others, even my launch asks; my no ends it as its body said.
        const id = yield* launch(workspace, "outside")
        const asking = yield* runWhen(id, (run) => run.waits.some((it) => it._tag === "Confirm"))
        const card = asking.waits.find((it) => it._tag === "Confirm")
        assert.deepStrictEqual(
          [
            asking.status,
            asking.checked?.state,
            card?._tag === "Confirm" && keyOf(card.preview.label),
          ],
          ["waiting", "checking", "core.checks.card.outside"],
        )
        yield* client.AnswerWait({
          run: id,
          wait: card?.id ?? "",
          answer: { _tag: "Confirm", allow: false },
        })
        const outside = yield* runWhen(id, ended)
        assert.deepStrictEqual(
          [outside.status, outside.checked?.state, keyOf(outside.checked?.why ?? null)],
          ["succeeded", "skipped", "core.checks.why.byMe"],
        )
        // Nothing ran: nothing was kept.
        assert.isNull(yield* keptOf(id))
      }),
    ),
  )

  it.live(
    "ask me before a plugin's run starts commands I never approved here; my yes approves them",
    () =>
      withApp(({ workspace, home }) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* registerProbes({ alone: { checks: check("false") } })
          const byTrigger = () =>
            Effect.flatMap(Launcher, (launcher) =>
              launcher.launchByTrigger("probe", {
                trigger: "test",
                subject: { kind: "probe", name: "alone" },
                targets: [{ kind: WORKSPACE_KIND, id: workspace }],
              }),
            )
          const initial = (yield* byTrigger()).id
          const asking = yield* runWhen(initial, (run) =>
            run.waits.some((it) => it._tag === "Confirm"),
          )
          const card = asking.waits.find((it) => it._tag === "Confirm")
          assert.deepStrictEqual(
            card?._tag === "Confirm" && [keyOf(card.preview.label), card.preview.text],
            ["core.checks.card.unapproved", "```sh\nfalse\n```"],
          )
          assert.isFalse(existsSync(`${home}/check-approvals.json`))
          yield* client.AnswerWait({
            run: initial,
            wait: card?.id ?? "",
            answer: { _tag: "Confirm", allow: true },
          })
          const failed = yield* runWhen(initial, ended)
          assert.deepStrictEqual([failed.status, failed.checked?.state], ["failed", "failed"])
          const approvals = JSON.parse(readFileSync(`${home}/check-approvals.json`, "utf8"))
          assert.deepStrictEqual(Object.keys(approvals.workspaces[workspace]), ["false"])
          // Approved for this workspace: the next run of the plugin runs them without asking.
          const second = yield* runWhen((yield* byTrigger()).id, ended)
          assert.deepStrictEqual(
            [second.status, second.checked?.state, second.waits],
            ["failed", "failed", []],
          )
          // Taken back on Settings › Permissions: the next one asks again.
          const held = client
            .WatchPermissions()
            .pipe(
              Stream.map((groups) => groups.find((one) => one.book === "checks")?.holders ?? []),
            )
          const [holder] = yield* first(held, (all) => all.length > 0)
          assert.deepStrictEqual(
            [holder?.id, holder?.permissions.map((one) => [one.id, one.value])],
            [workspace, [["false", "auto"]]],
          )
          yield* client.SetPermissions({
            owner: CORE_SOURCE,
            book: "checks",
            holder: workspace,
            digest: holder?.digest ?? "",
            values: { false: "ask" },
          })
          assert.deepStrictEqual(yield* first(held), [])
          yield* runWhen((yield* byTrigger()).id, (run) =>
            run.waits.some((it) => it._tag === "Confirm"),
          )
        }),
      ),
  )

  it.live("run without a card after text of others when Claude ran in auto there", () =>
    withApp(({ workspace, home }) =>
      Effect.gen(function* () {
        yield* registerProbes({
          auto: {
            checks: check("true"),
            body: (scope) =>
              Effect.andThen(
                Effect.orDie(scope.openSession({ permissionMode: "auto" })),
                scope.markOutside,
              ),
          },
        })
        const run = yield* runWhen(yield* launch(workspace, "auto"), ended)
        assert.deepStrictEqual([run.status, run.checked?.state], ["succeeded", "passed"])
        // My launch approved them for this workspace.
        const approvals = JSON.parse(readFileSync(`${home}/check-approvals.json`, "utf8"))
        assert.deepStrictEqual(Object.keys(approvals.workspaces[workspace]), ["true"])
      }),
    ),
  )

  it.live("give the work back once when a command fails, then the next round decides", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const touch = (file: string) => Effect.sync(() => writeFileSync(`${folder}/${file}`, ""))
        const asked = yield* registerProbesAsked({
          mends: {
            checks: {
              commands: [
                {
                  name: "test",
                  run: "test -f mended || { echo 'expected 245, got 244'; exit 1; }",
                },
                { name: "types", run: "true" },
              ],
            },
            repair: () => touch("mended"),
          },
          // Its repair fails, yet it wrote the fix first: the commands decide, not Claude.
          gives: {
            checks: check("test -f given"),
            repair: () =>
              Effect.andThen(
                touch("given"),
                Effect.fail(new RunFailed({ message: literal("Claude hit its limit.") })),
              ),
          },
          stays: { checks: check("exit 1") },
          missing: { checks: check("nope-not-here") },
          never: { checks: { commands: [{ name: "test", run: "exit 1" }], repair: false } },
        })
        const mends = yield* launch(workspace, "mends")
        const mended = yield* runWhen(mends, ended)
        assert.deepStrictEqual(
          [mended.status, mended.checked?.state, mended.checked?.repairAsked, mended.error],
          ["succeeded", "repaired", true, null],
        )
        const [message] = asked.repaired.get("mends") ?? []
        assert.strictEqual(asked.repaired.get("mends")?.length, 1)
        assert.include(message, "These failed: test.")
        assert.include(message, "expected 245, got 244")
        assert.notInclude(message, "types · ")
        const kept = yield* keptOf(mends)
        assert.deepStrictEqual(
          kept?.rounds.map((round) => [round.n, round.state]),
          [
            [1, "failed"],
            [2, "passed"],
          ],
        )
        assert.deepStrictEqual(
          [kept?.repair?.afterRound, kept?.repair?.failed, kept?.repair?.error],
          [1, ["test"], null],
        )
        assert.strictEqual(asked.started.get("mends"), 1)

        const gives = yield* runWhen(yield* launch(workspace, "gives"), ended)
        assert.deepStrictEqual([gives.status, gives.checked?.state], ["succeeded", "repaired"])
        assert.deepStrictEqual((yield* keptOf(gives.id))?.repair?.error, {
          literal: "Claude hit its limit.",
        })

        // Still failing after its one repair: failed, and never a second.
        const stays = yield* runWhen(yield* launch(workspace, "stays"), ended)
        assert.deepStrictEqual(
          [stays.status, stays.checked?.state, stays.checked?.repairAsked, keyOf(stays.error)],
          ["failed", "failed", true, "core.checks.runFailed"],
        )
        assert.strictEqual(asked.repaired.get("stays")?.length, 1)
        const client = yield* coreClient
        yield* client.ResumeRun({ id: stays.id })
        yield* runWhen(stays.id, (run) => run.status === "running")
        const again = yield* runWhen(stays.id, ended)
        assert.deepStrictEqual([again.status, again.checked?.state], ["failed", "failed"])
        assert.strictEqual((yield* keptOf(stays.id))?.rounds.length, 3)
        assert.strictEqual(asked.repaired.get("stays")?.length, 1)

        // A command not found is not Claude's fault; an action may refuse the repair.
        const missing = yield* runWhen(yield* launch(workspace, "missing"), ended)
        const never = yield* runWhen(yield* launch(workspace, "never"), ended)
        assert.deepStrictEqual(
          [missing.status, missing.checked?.repairAsked, never.status, never.checked?.repairAsked],
          ["failed", false, "failed", false],
        )
        assert.isUndefined(asked.repaired.get("missing"))
        assert.isUndefined(asked.repaired.get("never"))
      }),
    ),
  )

  it.live("keep a secret of the vault out of what they show, keep and log", () =>
    withApp(({ workspace, home }) =>
      Effect.gen(function* () {
        const secret = "s3cr3t-of-the-vault-1234"
        yield* (yield* Redactor).add(Redacted.make(secret))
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
  for (const resumes of [false, true]) {
    it.live(
      `a repair cut by a restart is never asked again: Resume ${resumes ? "goes on with it, then" : "runs"} the round after it`,
      () =>
        Effect.gen(function* () {
          const home = yield* homeWithRepo
          const daive = TestApp({ home })
          const { id, folder, first } = yield* Effect.gen(function* () {
            const { workspace, folder } = yield* addApi
            const asked = yield* registerProbesAsked(
              { cut: { checks: check("test -f mended"), repair: () => Effect.never } },
              { resumes },
            )
            const id = yield* launch(workspace, "cut")
            yield* runWhen(id, (run) => run.checked?.state === "repairing")
            yield* eventually(
              Effect.sync(() => asked.repaired.get("cut")?.length ?? 0),
              (n) => n > 0,
            )
            return {
              id,
              folder,
              first: [asked.started.get("cut"), asked.repaired.get("cut")?.length],
            }
          }).pipe(Effect.provide(daive), Effect.scoped)
          assert.deepStrictEqual(first, [1, 1])

          yield* Effect.gen(function* () {
            const client = yield* coreClient
            const cut = yield* runWhen(id, (run) => run.status === "interrupted")
            assert.deepStrictEqual(
              [cut.checked?.state, cut.checked?.repairAsked],
              ["repairing", true],
            )
            const asked = yield* registerProbesAsked(
              { cut: { checks: check("test -f mended"), repair: () => Effect.never } },
              { resumes },
            )
            yield* Effect.sync(() => writeFileSync(`${folder}/mended`, ""))
            yield* client.ResumeRun({ id })
            const passed = yield* runWhen(id, (run) => run.status === "succeeded")
            assert.deepStrictEqual(
              [passed.checked?.state, passed.checked?.repairAsked],
              ["repaired", true],
            )
            assert.deepStrictEqual(
              [asked.started.get("cut"), asked.repaired.get("cut"), asked.resumed.get("cut")],
              [undefined, undefined, resumes ? 1 : undefined],
            )
            assert.deepStrictEqual(
              (yield* keptOf(id))?.rounds.map((round) => [round.n, round.state]),
              [
                [1, "failed"],
                [2, "passed"],
              ],
            )
          }).pipe(Effect.provide(daive), Effect.scoped)
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    )
  }

  it.live("a card cut by a restart asks again, never the body nor its conversation", () =>
    Effect.gen(function* () {
      const home = yield* homeWithRepo
      const daive = TestApp({ home })
      const probes = { alone: { checks: check("true") } }
      const confirmOf = (run: Run) => run.waits.find((wait) => wait._tag === "Confirm")
      const { id, card, before, waiting } = yield* Effect.gen(function* () {
        const { workspace } = yield* addApi
        const started = yield* registerProbes(probes)
        const launched = yield* (yield* Launcher).launchByTrigger("probe", {
          trigger: "test",
          subject: { kind: "probe", name: "alone" },
          targets: [{ kind: WORKSPACE_KIND, id: workspace }],
        })
        const asking = yield* runWhen(launched.id, (run) => confirmOf(run) !== undefined)
        return {
          id: launched.id,
          card: confirmOf(asking)?.id,
          before: started.get("alone"),
          // Its file as a crash would leave it: waiting for my answer.
          waiting: readFileSync(`${home}/runs/${launched.id}.json`, "utf8"),
        }
      }).pipe(Effect.provide(daive), Effect.scoped)
      assert.strictEqual(before, 1)
      yield* Effect.sync(() => writeFileSync(`${home}/runs/${id}.json`, waiting))

      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const started = yield* registerProbes(probes)
        const again = yield* runWhen(id, (run) => {
          const wait = confirmOf(run)
          return wait !== undefined && wait.id !== card
        })
        assert.deepStrictEqual(
          [again.status, again.checked?.state, again.waits.length],
          ["waiting", "checking", 1],
        )
        yield* client.AnswerWait({
          run: id,
          wait: confirmOf(again)?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        const passed = yield* runWhen(id, ended)
        assert.deepStrictEqual([passed.status, passed.checked?.state], ["succeeded", "passed"])
        assert.isUndefined(started.get("alone"))
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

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

  describe("with their stamps of the folder, on a real repository", () => {
    /** The repository's status, refs and index, read with real git from outside the app. */
    const repoState = (home: string, folder: string) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const index = Buffer.from(yield* fs.readFile(`${folder}/.git/index`)).toString("base64")
        return {
          index,
          status: yield* git(folder, ["status", "--porcelain=v2", "-z", "--untracked-files=all"]),
          refs: yield* git(folder, ["for-each-ref"]),
          stash: yield* git(folder, ["stash", "list"]),
        }
      }).pipe(Effect.provide(WorkspacePortsAt(home.slice(0, -"/home".length))))

    it.live("name a file written while a command ran, as unsettled, and the run succeeds", () =>
      withApp(({ workspace }) =>
        Effect.gen(function* () {
          yield* registerProbes({ writes: { checks: check("echo built > written.txt") } })
          const id = yield* launch(workspace, "writes")
          const done = yield* runWhen(id, ended)
          assert.deepStrictEqual([done.status, done.checked?.state], ["succeeded", "unsettled"])
          const round = (yield* keptOf(id))?.rounds[0]
          assert.deepStrictEqual(
            [round?.state, round?.moved, round?.partial],
            ["unsettled", ["written.txt"], false],
          )
          assert.match(round?.before ?? "", /^[0-9a-f]{40}$/)
          assert.notStrictEqual(round?.before, round?.after)
          // Nothing moved since the round: the same files.
          const client = yield* coreClient
          assert.deepStrictEqual(yield* client.ReadCheckFreshness({ run: id }), { _tag: "Same" })
        }),
      ),
    )

    it.live(
      "try a failed command again on the same files: flaky when it then passes, the repository untouched",
      () =>
        withApp(({ workspace, folder, home }) =>
          Effect.gen(function* () {
            // A counter outside the repository: the command fails once in two.
            const counter = `${home}/counter`
            yield* registerProbes({
              flaky: {
                checks: check(
                  `n=$(cat '${counter}' 2>/dev/null || echo 0); echo $((n + 1)) > '${counter}'; [ $((n % 2)) -eq 1 ]`,
                ),
              },
              broken: { checks: check("exit 4") },
            })
            const before = yield* repoState(home, folder)
            const id = yield* launch(workspace, "flaky")
            const done = yield* runWhen(id, ended)
            assert.deepStrictEqual([done.status, done.checked?.state], ["succeeded", "flaky"])
            const attempt = (yield* keptOf(id))?.rounds[0]?.attempts[0]
            assert.deepStrictEqual(
              [attempt?.end, attempt?.second?.end],
              [
                { _tag: "Exited", code: 1 },
                { _tag: "Exited", code: 0 },
              ],
            )
            // Each stamp lives in Daive's own store: no index, ref nor stash of the repository moved.
            assert.deepStrictEqual(yield* repoState(home, folder), before)

            // Failed twice: the run fails, its repair not spent on a second try that said the same.
            const broken = yield* launch(workspace, "broken")
            const failed = yield* runWhen(broken, ended)
            assert.deepStrictEqual([failed.status, failed.checked?.state], ["failed", "failed"])
            const again = (yield* keptOf(broken))?.rounds[0]?.attempts[0]
            assert.deepStrictEqual(again?.second?.end, { _tag: "Exited", code: 4 })
          }),
        ),
    )

    it.live("say what the one repair changed, and which files changed since the last round", () =>
      withApp(({ workspace, folder }) =>
        Effect.gen(function* () {
          const asked = yield* registerProbesAsked({
            fixes: {
              checks: check("test -f fixed.test.js"),
              repair: () =>
                Effect.sync(() => {
                  writeFileSync(`${folder}/fixed.test.js`, "ok\n")
                  writeFileSync(`${folder}/code.js`, "ok\n")
                }),
            },
          })
          const id = yield* launch(workspace, "fixes")
          const done = yield* runWhen(id, ended)
          assert.deepStrictEqual([done.status, done.checked?.state], ["succeeded", "repaired"])
          assert.strictEqual(asked.repaired.get("fixes")?.length, 1)
          // The test first: what a repair should not have touched.
          assert.deepStrictEqual((yield* keptOf(id))?.repair?.changed, {
            files: ["fixed.test.js", "code.js"],
            more: 0,
          })
          const client = yield* coreClient
          assert.deepStrictEqual(yield* client.ReadCheckFreshness({ run: id }), { _tag: "Same" })
          writeFileSync(`${folder}/code.js`, "changed\n")
          assert.deepStrictEqual(yield* client.ReadCheckFreshness({ run: id }), {
            _tag: "Changed",
            files: ["code.js"],
            more: 0,
          })
        }),
      ),
    )
  })
})
