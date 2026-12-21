import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  type CatalogSnapshot,
  type CheckRound,
  type Checks,
  type LaunchRequest,
  literal,
  NO_CHOICES,
  plan,
  type Run,
  subjectKey,
  type TargetLookup,
  type TryOutput,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import type { ActionKind, RunScope } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real commands on a real repository: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

interface Ctx {
  readonly workspace: string
  readonly folder: string
  readonly home: string
}

/** The real app on a temporary home, its Claude Code scripted, the repository `api` added. */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-scope-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      const all: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces(), (it) =>
        it.some((one) => one.id === id),
      )
      const folder = all.find((one) => one.id === id)?.path ?? ""
      return yield* test({ workspace: id, folder, home })
    }).pipe(Effect.provide(TestApp({ home })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The checks of one command named `check`. */
const one = (run: string, timeout?: number): Checks => ({
  commands: [{ name: "check", run, ...(timeout === undefined ? {} : { timeout }) }],
})

/** What a body saw of its calls to `scope.check`, by action: each round, `null` for a no. */
type Seen = Map<string, Array<CheckRound | null>>

/**
 * Registers the kind `looper`, one action per entry of `bodies`, on a workspace, with no checks of
 * its own: each body is the kind's own, and `seen` keeps what its calls to `scope.check` gave.
 */
const registerLoopers = (
  bodies: Readonly<
    Record<
      string,
      (scope: RunScope, seen: Array<CheckRound | null>) => ReturnType<ActionKind["start"]>
    >
  >,
) =>
  Effect.gen(function* () {
    const seen: Seen = new Map()
    yield* (yield* Catalog).registerActionKind("looper", {
      kind: "looper",
      label: literal("Looper"),
      dryRuns: true,
      definitions: Stream.concat(
        Stream.make(
          Object.keys(bodies).map((name) => ({
            name,
            label: literal(name),
            description: literal(name),
            inputs: [],
            outputs: [],
            bindings: [{ kind: WORKSPACE_KIND }],
            effects: "local" as const,
            issues: [],
          })),
        ),
        Stream.never,
      ),
      start: (scope) => {
        const name = scope.run.subject.name
        const mine: Array<CheckRound | null> = []
        seen.set(name, mine)
        return bodies[name]?.(scope, mine) ?? Effect.void
      },
    })
    return seen
  })

/** Launches `looper:<name>` on the workspace as the dialog would: its run's id. */
const launch = (workspace: string, name: string, shadow = false) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject = { kind: "looper", name }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (it) => subjectKey(it.subject) === subjectKey(subject),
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

const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), when).pipe(Effect.timeout("20 seconds")),
  )

const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"

const confirmOf = (run: Run) => run.waits.find((it) => it._tag === "Confirm")

/** What `TryCommand` printed, collected until it ends. */
const tried = (workspace: string, path: string, command: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    return Array.from(
      yield* Stream.runCollect(client.TryCommand({ workspace, path, command })),
    ) as ReadonlyArray<TryOutput>
  })

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("a body that checks (RunScope.check)", () => {
  it.live("loops until its check passes, each call one round with nothing kept", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const seen = yield* registerLoopers({
          loop: (scope, mine) =>
            Effect.gen(function* () {
              // Each try of the loop is a call; each round runs its command once, never twice.
              for (let turn = 1; turn <= 5; turn++) {
                const round = yield* scope.check(
                  one('echo x >> calls; echo "turn $(wc -l < calls | tr -d " ")"; test -f done'),
                )
                mine.push(round)
                if (round?.state === "passed") return
                if (turn === 3) writeFileSync(`${scope.cwd}/done`, "")
              }
            }),
        })
        const run = yield* runWhen(yield* launch(workspace, "loop"), ended)
        assert.deepStrictEqual([run.status, run.checked, run.error], ["succeeded", null, null])
        const rounds = seen.get("loop") ?? []
        // It stopped at the right turn: three that failed, the fourth passed.
        assert.deepStrictEqual(
          rounds.map((round) => round?.state),
          ["failed", "failed", "failed", "passed"],
        )
        assert.deepStrictEqual(
          rounds.map((round) => round?.attempts[0]?.end),
          [
            { _tag: "Exited", code: 1 },
            { _tag: "Exited", code: 1 },
            { _tag: "Exited", code: 1 },
            { _tag: "Exited", code: 0 },
          ],
        )
        assert.deepStrictEqual(
          rounds.map((round) => round?.attempts[0]?.stdout.trim()),
          ["turn 1", "turn 2", "turn 3", "turn 4"],
        )
        assert.isTrue(rounds.every((round) => round?.attempts[0]?.second === null))
        assert.isTrue(rounds.every((round) => (round?.attempts[0]?.durationMs ?? -1) >= 0))
        // One try each: the counter has four lines, not eight.
        assert.strictEqual(readFileSync(`${folder}/calls`, "utf8").trim().split("\n").length, 4)
        // Nothing kept: no file of checks, no state on the run.
        const client = yield* coreClient
        const event = yield* first(client.WatchRunChecks({ run: run.id }))
        assert.deepStrictEqual(event._tag === "Kept" && event.checks, null)
        // The log says how each ended, never what it printed.
        const logged = yield* first(client.WatchRunLog({ id: run.id, from: 0 }), (chunk) =>
          chunk.text.includes("check check: exit 0"),
        ).pipe(Effect.timeout("10 seconds"))
        assert.include(logged.text, "[daive] check check: exit 1 after")
        assert.notInclude(logged.text, "turn 1")
      }),
    ),
  )

  it.live("asks again at each call after text from outside, and a no is null", () =>
    withApp(({ workspace }) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const seen = yield* registerLoopers({
          outside: (scope, mine) =>
            Effect.gen(function* () {
              yield* scope.markOutside
              mine.push(yield* scope.check(one("true")))
              mine.push(yield* scope.check(one("true")))
            }),
        })
        const id = yield* launch(workspace, "outside")
        // Even my launch asks, the body having read text of others; the run says it waits for me.
        const first = yield* runWhen(id, (run) => confirmOf(run) !== undefined)
        const card = confirmOf(first)
        assert.deepStrictEqual(
          [first.status, first.checked, card?._tag === "Confirm" && keyOf(card.preview.label)],
          ["waiting", null, "core.checks.card.outside"],
        )
        yield* client.AnswerWait({
          run: id,
          wait: card?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        // That yes held for that call alone: the second asks again.
        const second = yield* runWhen(id, (run) => {
          const wait = confirmOf(run)
          return wait !== undefined && wait.id !== card?.id
        })
        yield* client.AnswerWait({
          run: id,
          wait: confirmOf(second)?.id ?? "",
          answer: { _tag: "Confirm", allow: false },
        })
        const done = yield* runWhen(id, ended)
        assert.strictEqual(done.status, "succeeded")
        const rounds = seen.get("outside") ?? []
        assert.deepStrictEqual(
          rounds.map((round) => round?.state ?? null),
          ["passed", null],
        )
      }),
    ),
  )

  it.live("runs a trigger's commands only once I approved them for this workspace", () =>
    withApp(({ workspace, home }) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const seen = yield* registerLoopers({
          alone: (scope, mine) =>
            Effect.gen(function* () {
              mine.push(yield* scope.check(one("true")))
              mine.push(yield* scope.check(one("true")))
            }),
        })
        const launcher = yield* Launcher
        const started = yield* launcher.launchByTrigger("looper", {
          trigger: "test",
          subject: { kind: "looper", name: "alone" },
          targets: [{ kind: WORKSPACE_KIND, id: workspace }],
        })
        const asking = yield* runWhen(started.id, (run) => confirmOf(run) !== undefined)
        const card = confirmOf(asking)
        assert.deepStrictEqual(
          card?._tag === "Confirm" && [keyOf(card.preview.label), card.preview.text],
          ["core.checks.card.unapproved", "```sh\ntrue\n```"],
        )
        assert.isFalse(existsSync(`${home}/check-approvals.json`))
        yield* client.AnswerWait({
          run: started.id,
          wait: card?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        const done = yield* runWhen(started.id, ended)
        assert.deepStrictEqual([done.status, done.waits], ["succeeded", []])
        // My yes approved it for this workspace: the second call ran without a card.
        assert.deepStrictEqual(
          (seen.get("alone") ?? []).map((round) => round?.state ?? null),
          ["passed", "passed"],
        )
        const approvals = JSON.parse(readFileSync(`${home}/check-approvals.json`, "utf8"))
        assert.deepStrictEqual(Object.keys(approvals.workspaces[workspace]), ["true"])
      }),
    ),
  )

  it.live("is null in a dry run, and runs nothing", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const seen = yield* registerLoopers({
          dry: (scope, mine) =>
            Effect.gen(function* () {
              mine.push(yield* scope.check(one("touch ran")))
            }),
        })
        const run = yield* runWhen(yield* launch(workspace, "dry", true), ended)
        assert.strictEqual(run.status, "succeeded")
        assert.deepStrictEqual(seen.get("dry"), [null])
        assert.isFalse(existsSync(`${folder}/ran`))
      }),
    ),
  )

  it.live("stops its command with the run, and past its timeout", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const seen = yield* registerLoopers({
          slow: (scope, mine) =>
            Effect.gen(function* () {
              mine.push(yield* scope.check(one("sleep 30", 1)))
            }),
          held: (scope) => Effect.asVoid(scope.check(one("echo $$ > check.pid; exec sleep 30"))),
        })
        const begun = Date.now()
        yield* runWhen(yield* launch(workspace, "slow"), ended)
        assert.isBelow(Date.now() - begun, 10_000)
        assert.deepStrictEqual(seen.get("slow")?.[0]?.attempts[0]?.end, {
          _tag: "TimedOut",
          seconds: 1,
        })

        const id = yield* launch(workspace, "held")
        const pid = Number(
          (yield* eventually(
            Effect.sync(() =>
              existsSync(`${folder}/check.pid`) ? readFileSync(`${folder}/check.pid`, "utf8") : "",
            ),
            (text) => text.trim() !== "",
          )).trim(),
        )
        assert.isTrue(alive(pid))
        yield* client.StopRun({ id })
        yield* runWhen(id, (run) => run.status === "cancelled")
        yield* eventually(
          Effect.sync(() => alive(pid)),
          (still) => !still,
        )
        assert.isFalse(alive(pid))
      }),
    ),
  )
})

describe("TryCommand", () => {
  it.live("runs a command in a folder of the workspace and ends with how it ended", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const outputs = yield* tried(workspace, folder, "echo here; echo there >&2; pwd; exit 3")
        const last = outputs.at(-1)
        assert.deepStrictEqual(last?.end, { _tag: "Exited", code: 3 })
        assert.deepStrictEqual(
          [last?.stdout.includes("here"), last?.stderr.trim(), last?.stdout.includes(folder)],
          [true, "there", true],
        )
        // Only the last one has ended; the ones before, if any, say it is still running.
        assert.isTrue(outputs.slice(0, -1).every((it) => it.end === null))
        // A path below the workspace, and one relative to it, are its folders too.
        const ran = yield* tried(workspace, ".", "pwd")
        assert.deepStrictEqual(ran.at(-1)?.end, { _tag: "Exited", code: 0 })
        // A command not found is told as the shell tells it.
        const missing = yield* tried(workspace, folder, "nope-not-here")
        assert.deepStrictEqual(missing.at(-1)?.end, { _tag: "Exited", code: 127 })
      }),
    ),
  )

  it.live(
    "refuses a folder that is not the workspace's, an empty command, an unknown workspace",
    () =>
      withApp(({ workspace, folder, home }) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const refusal = (workspaceId: string, path: string, command: string) =>
            Effect.map(
              Effect.flip(
                Stream.runCollect(client.TryCommand({ workspace: workspaceId, path, command })),
              ),
              (error) => (error._tag === "Refused" ? keyOf(error.message) : error._tag),
            )
          assert.strictEqual(yield* refusal(workspace, home, "true"), "core.checks.try.notHere")
          assert.strictEqual(
            yield* refusal(workspace, `${folder}/../..`, "true"),
            "core.checks.try.notHere",
          )
          assert.strictEqual(
            yield* refusal(workspace, `${folder}/nowhere`, "true"),
            "core.checks.try.gone",
          )
          assert.strictEqual(yield* refusal(workspace, folder, "   "), "core.checks.issue.runEmpty")
          assert.strictEqual(yield* refusal("nope", folder, "true"), "core.workspaces.unknown")
        }),
      ),
  )

  it.live("kills the command when its stream is closed", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        // Read until the command says where it is, then close the stream.
        yield* client
          .TryCommand({
            workspace,
            path: folder,
            command: "echo $$ > try.pid; echo up; exec sleep 30",
          })
          .pipe(
            Stream.takeUntil((out) => out.stdout.includes("up")),
            Stream.runDrain,
          )
        const pid = Number(readFileSync(`${folder}/try.pid`, "utf8").trim())
        yield* eventually(
          Effect.sync(() => alive(pid)),
          (still) => !still,
        )
        assert.isFalse(alive(pid))
      }),
    ),
  )

  it.live("keeps a secret of the vault out of what it shows", () =>
    withApp(({ workspace, folder }) =>
      Effect.gen(function* () {
        // A token of a known shape, printed by the command itself.
        const outputs = yield* tried(workspace, folder, "echo glpat-abcdefghij0123456789")
        const text = outputs.map((it) => it.stdout).join("")
        assert.notInclude(text, "glpat-abcdefghij0123456789")
      }),
    ),
  )
})
