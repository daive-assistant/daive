import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  type ActionDef,
  type CatalogSnapshot,
  literal,
  NO_CHOICES,
  type Notification,
  type OperationPreview,
  plan,
  type Run,
  type RunSummary,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { type ActionKind, RunInterrupted, type RunScope } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Schedule, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HeldSessions,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Two or three Daives one after the other, on real repositories: more than the default under load.
vi.setConfig({ testTimeout: 60_000 })

describe("a restart of Daive", () => {
  it.live(
    "brings back the sessions it held, a working one as interrupted",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        /** A Daive on `home`: built again, a Daive that restarted. */
        const daive = TestApp({ home })

        const [working, quiet] = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const working = yield* sessions.create({ cwd: folder, title: "Working" })
          const quiet = yield* sessions.create({ cwd: folder, title: "Quiet" })
          yield* sessions.send(working.id, "hang")
          yield* sessions.send(working.id, "queued")
          const running = yield* sessions.get(working.id)
          assert.strictEqual(running.status, "running")
          assert.strictEqual(running.queued.length, 1)
          return [working.id, quiet.id] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const back = yield* sessions.get(working)
          assert.strictEqual(back.status, "interrupted")
          assert.isFalse(back.live)
          assert.isTrue(back.started)
          // What waited for the cut turn is not sent by itself.
          assert.deepStrictEqual(back.queued, [])
          assert.strictEqual((yield* sessions.get(quiet)).status, "idle")

          // Daive kept no conversation: it reads again what Claude Code kept (the message the cut
          // turn answered), and says what happened.
          const entries = yield* sessions.watch(working).pipe(Stream.take(2), Stream.runCollect)
          assert.deepStrictEqual(
            entries.map(({ seq, event }) => [seq, event._tag]),
            [
              [1, "UserMessage"],
              [2, "SessionNotice"],
            ],
          )
          // What came from the transcript says so: its time is the rebuild's.
          assert.deepStrictEqual(
            entries.map((entry) => entry.rebuilt === true),
            [true, false],
          )

          // Nothing started again by itself; the next message resumes the same conversation.
          yield* sessions.send(working, "continue")
          const opened = (yield* ClaudeCodeCalls).opened.at(-1)
          assert.strictEqual(opened?.sessionId, working)
          assert.isTrue(opened?.resume)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    // Two Daives start one after the other: more than the default 5 s under a full run.
    30_000,
  )

  it.live(
    "brings back a turn paused for the usage limit as interrupted, its pause gone",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home })

        const id = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          ;(yield* Scripted).turnFault = "quota"
          const session = yield* sessions.create({ cwd: folder, title: "Paused" })
          yield* sessions.send(session.id, "hello")
          const paused = yield* eventually(sessions.get(session.id), (now) => now.pause != null)
          assert.strictEqual(paused.status, "running")
          return session.id
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const back = yield* (yield* HeldSessions).get(id)
          assert.strictEqual(back.status, "interrupted")
          assert.isNull(back.pause ?? null)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "counts once the answers a resumed session's total already carries",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home })
        /** The `TurnFinished` that ends the next answer of `id`, after `text`. */
        const answer = (id: string, text: string) =>
          Effect.gen(function* () {
            const sessions = yield* HeldSessions
            const ends = yield* sessions.watch(id).pipe(
              Stream.filter((entry) => entry.event._tag === "TurnFinished" && !entry.rebuilt),
              Stream.take(1),
              Stream.runCollect,
              Effect.forkScoped,
            )
            yield* sessions.send(id, text)
            const [ended] = yield* Fiber.join(ends)
            return ended?.event._tag === "TurnFinished" ? ended.event : null
          })

        const id = yield* Effect.gen(function* () {
          const session = yield* (yield* HeldSessions).create({ cwd: folder, title: "Costs" })
          const first = yield* answer(session.id, "hello")
          assert.strictEqual(first?.costUsd, 0.01)
          assert.strictEqual(first?.reportedUsd, 0.01)
          assert.deepStrictEqual(first?.usage?.models.scripted, {
            input: 1_200,
            output: 300,
            cacheRead: 9_000,
            cacheWrite: 0,
            webSearches: 0,
            costUsd: 0.01,
          })
          return session.id
        }).pipe(Effect.provide(daive), Effect.scoped)

        // The resumed process carries on from the total its transcript saved, as the SDK says.
        yield* Effect.gen(function* () {
          const again = yield* answer(id, "again")
          assert.strictEqual(again?.reportedUsd, 0.02)
          assert.strictEqual(again?.costUsd, 0.02)
          // The session's own total follows its TurnFinished.
          const sessions = yield* HeldSessions
          const total = yield* sessions.get(id).pipe(
            Effect.map((session) => session.costUsd),
            Effect.repeat({ until: (usd) => usd !== 0.01, schedule: Schedule.spaced("10 millis") }),
            Effect.timeout("2 seconds"),
          )
          assert.strictEqual(total, 0.02)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live("titles a session resumed from Claude Code by reference, never by its summary", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      const daive = TestApp({ home })
      const id = yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const one = yield* sessions.create({ cwd: folder, title: "What I first asked" })
        yield* sessions.send(one.id, "hi")
        return one.id
      }).pipe(Effect.provide(daive), Effect.scoped)
      // Daive forgot it; Claude Code still keeps it, with a summary.
      yield* fs.remove(`${home}/sessions.json`)

      yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const [past] = yield* sessions.past(10)
        assert.strictEqual(past?.id, id)
        assert.strictEqual(past?.title, "What I first asked")
        const resumed = yield* sessions.resume(id)
        assert.notInclude(resumed.title, "What I first asked")
        assert.include(resumed.title, id.slice(0, 8))
      }).pipe(Effect.provide(daive), Effect.scoped)
      assert.notInclude(yield* fs.readFileString(`${home}/sessions.json`), "What I first asked")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

/** Daive's home, the workspace `api` added in it, and a Daive on it: built again, one that restarted. */
interface Restartable {
  readonly home: string
  readonly workspace: string
  readonly daive: ReturnType<typeof TestApp>
}

/**
 * A home whose person's folder holds the repository `api`, added as a workspace by a first Daive
 * that then stops; `test` builds Daive on that home as many times as it restarts it.
 */
const withHome = <A, E, R>(test: (restartable: Restartable) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    const daive = TestApp({ home })
    const workspace = yield* Effect.gen(function* () {
      const client = yield* coreClient
      return (yield* client.AddWorkspace({ path: "~/api" })).id
    }).pipe(Effect.provide(daive), Effect.scoped)
    return yield* test({ home, workspace, daive })
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

type Body = ActionKind["start"]

/** Registers the kind `acme` as a plugin's layer does once it loads: one action per body. */
const registerAcme = (
  bodies: Readonly<Record<string, Body>>,
  more: Partial<Pick<ActionKind, "resume" | "reattach" | "cancel">> = {},
) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerActionKind("acme", {
      kind: "acme",
      label: literal("Acme"),
      definitions: Stream.concat(
        Stream.make(
          Object.keys(bodies).map(
            (name): ActionDef => ({
              name,
              label: literal(name),
              description: literal(name),
              inputs: [],
              outputs: [],
              bindings: [{ kind: WORKSPACE_KIND }],
              effects: "read",
              issues: [],
            }),
          ),
        ),
        Stream.never,
      ),
      start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
      ...more,
    })
  })

/** Launches `acme:<name>` on the workspace as the dialog would, planned as it plans. */
const launch = (workspace: string, name: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject: Subject = { kind: "acme", name }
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
    return (yield* client.Launch({ request: planned.request })).run.id
  })

/** The run `id` once `when` holds of it. */
const runWhen = (id: string, when: (run: Run) => boolean = () => true) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), when).pipe(Effect.timeout("15 seconds")),
  )

/** The run `id` as its file keeps it, once `when` holds of it: it is written just after it changes. */
const onDisk = (home: string, id: string, when: (run: Run) => boolean) =>
  eventually(
    Effect.sync(
      () => (JSON.parse(readFileSync(`${home}/runs/${id}.json`, "utf8")) as { run: Run }).run,
    ),
    when,
  )

const PREVIEW: OperationPreview = {
  operation: "acme.post",
  label: literal("Post a note"),
  target: null,
  text: "Hello",
  facts: [],
}

const DAY = 24 * 60 * 60 * 1000

describe("runs across a restart of Daive", () => {
  it.live("a run under way is interrupted, told, and resumed when I ask", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        const id = yield* Effect.gen(function* () {
          yield* registerAcme({
            work: (scope) => Effect.andThen(scope.log("started"), Effect.never),
          })
          const id = yield* launch(workspace, "work")
          yield* runWhen(id, (it) => it.status === "running")
          yield* onDisk(home, id, (it) => it.status === "running")
          // Its body has begun: a run is served `running` once it is on disk, before its body.
          yield* first((yield* coreClient).WatchRunLog({ id, from: 0 }), (chunk) =>
            chunk.text.includes("started"),
          ).pipe(Effect.timeout("10 seconds"))
          return id
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const client = yield* coreClient
          // Cut before its kind's plugin is back: interrupted at once, with why, for me.
          const cut = yield* runWhen(id)
          assert.deepStrictEqual(
            [cut.status, keyOf(cut.error), cut.waitingForMe, cut.paused],
            ["interrupted", "core.run.interruptedByRestart", true, false],
          )
          const told = yield* first(
            client.WatchNotifications(),
            (all: ReadonlyArray<Notification>) => all.some((one) => one.key === `run:${id}`),
          )
          assert.deepStrictEqual(
            told.filter((one) => one.key === `run:${id}`).map((one) => one.kind),
            ["run.interrupted"],
          )

          // Its kind back, with a way to go on: resumed, then done; its log goes on.
          yield* registerAcme(
            { work: () => Effect.never },
            { resume: (scope) => scope.log("resumed") },
          )
          const resumed = yield* client.ResumeRun({ id })
          assert.strictEqual(resumed.status, "running")
          const done = yield* runWhen(id, (it) => it.status === "succeeded")
          assert.deepStrictEqual([done.error, done.waitingForMe], [null, false])
          // Read from its start, as the page reads it: what was kept, then what comes.
          const chunks = yield* client.WatchRunLog({ id, from: 0 }).pipe(
            Stream.takeUntil((chunk) => chunk.text.includes("resumed")),
            Stream.runCollect,
            Effect.timeout("10 seconds"),
          )
          assert.strictEqual(chunks.map((chunk) => chunk.text).join(""), "started\nresumed\n")

          // What happened, recorded across both Daives, each scoped to the run.
          const events = yield* Events
          const view = yield* eventually(events.view({ root: id }), (it) =>
            it.events.some((one) => one.name === "core.run.succeeded"),
          )
          assert.deepStrictEqual(view.events.map((one) => one.name).toReversed(), [
            "core.run.queued",
            "core.run.started",
            "core.run.interrupted",
            "core.run.resumed",
            "core.run.succeeded",
          ])
          assert.isTrue(view.events.every((one) => one.scope?.run === id && one.scope.root === id))
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live(
    "a waiting run is followed again once its kind is back; what it asked, it asks again",
    () =>
      withHome(({ home, workspace, daive }) =>
        Effect.gen(function* () {
          const [id, asked] = yield* Effect.gen(function* () {
            yield* registerAcme({
              post: (scope) =>
                Effect.gen(function* () {
                  yield* scope.wait({ id: "world", reason: literal("Later"), forMe: false })
                  yield* scope.confirm({ preview: PREVIEW })
                }),
            })
            const id = yield* launch(workspace, "post")
            const waiting = yield* onDisk(home, id, (it) =>
              it.waits.some((wait) => wait._tag === "Confirm"),
            )
            return [id, waiting.waits.find((wait) => wait._tag === "Confirm")?.id ?? ""] as const
          }).pipe(Effect.provide(daive), Effect.scoped)

          yield* Effect.gen(function* () {
            const client = yield* coreClient
            // Still waiting while its kind's plugin is not back.
            assert.strictEqual((yield* runWhen(id)).status, "waiting")

            const followed: Array<string> = []
            yield* registerAcme(
              { post: () => Effect.never },
              {
                reattach: (scope) =>
                  Effect.gen(function* () {
                    followed.push(scope.run.id)
                    const said = yield* scope.confirm({ preview: PREVIEW })
                    if (said === "allow") yield* scope.unwait("world")
                  }),
              },
            )
            // The question cut by the restart is gone; the kind asks it again.
            const again = yield* runWhen(id, (it) =>
              it.waits.some((wait) => wait._tag === "Confirm" && wait.id !== asked),
            )
            assert.deepStrictEqual(
              again.waits.map((wait) => wait._tag),
              ["Kind", "Confirm"],
            )
            const old = yield* Effect.flip(client.AnswerWait({ run: id, wait: asked, allow: true }))
            assert.strictEqual(keyOf(old), "core.run.noSuchWait")
            const confirm = again.waits.find((wait) => wait._tag === "Confirm")
            yield* client.AnswerWait({ run: id, wait: confirm?.id ?? "", allow: true })
            const done = yield* runWhen(id, (it) => it.status === "succeeded")
            assert.deepStrictEqual([done.waits, followed], [[], [id]])
          }).pipe(Effect.provide(daive), Effect.scoped)
        }),
      ),
  )

  it.live("a waiting run its kind cannot follow again is interrupted, with why", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        const waitOn = (scope: RunScope) =>
          Effect.andThen(
            scope.wait({ id: "world", reason: literal("Later"), forMe: false }),
            Effect.never,
          )
        const [lost, gone] = yield* Effect.gen(function* () {
          yield* registerAcme({ lost: waitOn, gone: waitOn })
          const lost = yield* launch(workspace, "lost")
          const gone = yield* launch(workspace, "gone")
          for (const id of [lost, gone]) yield* onDisk(home, id, (it) => it.status === "waiting")
          return [lost, gone] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          // Back with a `reattach` that finds what one waited on gone, and the other cannot.
          yield* registerAcme(
            { lost: waitOn, gone: waitOn },
            {
              reattach: (scope) =>
                scope.run.subject.name === "gone"
                  ? Effect.fail(
                      new RunInterrupted({ message: literal("What it waited on is gone.") }),
                    )
                  : waitOn(scope),
            },
          )
          const ended = yield* runWhen(gone, (it) => it.status === "interrupted")
          assert.deepStrictEqual(
            [ended.error, ended.waits, ended.waitingForMe],
            [literal("What it waited on is gone."), [], true],
          )
          // Followed again, the other still waits on the world, not on me.
          const kept = yield* runWhen(lost)
          assert.deepStrictEqual([kept.status, kept.waitingForMe], ["waiting", false])
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          // Back with no way to follow a run at all: interrupted by the restart.
          yield* registerAcme({ lost: waitOn, gone: waitOn })
          const cut = yield* runWhen(lost, (it) => it.status === "interrupted")
          assert.deepStrictEqual(
            [keyOf(cut.error), cut.waits, cut.waitingForMe],
            ["core.run.interruptedByRestart", [], true],
          )
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live("an abandon a restart cut ends the run cancelled, its path never followed again", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        const cancel = (scope: RunScope) =>
          Effect.andThen(
            scope.wait({ id: "clean", reason: literal("Cleaning"), forMe: false }),
            Effect.never,
          )
        const id = yield* Effect.gen(function* () {
          yield* registerAcme({ runs: () => Effect.never }, { cancel })
          const id = yield* launch(workspace, "runs")
          yield* runWhen(id, (it) => it.status === "running")
          yield* (yield* coreClient).AbandonRun({ id })
          yield* onDisk(home, id, (it) => it.abandoning && it.status === "waiting")
          return id
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const reattached: Array<string> = []
          yield* registerAcme(
            { runs: () => Effect.never },
            { cancel, reattach: (scope) => Effect.sync(() => void reattached.push(scope.run.id)) },
          )
          const cut = yield* runWhen(id)
          assert.deepStrictEqual(
            [cut.status, cut.abandoning, cut.waits, keyOf(cut.error)],
            ["cancelled", false, [], "core.run.abandonCutByRestart"],
          )
          yield* Effect.sleep("200 millis")
          assert.deepStrictEqual(reattached, [])
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live("at start, deletes the runs that ended longer ago than I keep them, a family whole", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        const [old, recent, parent, child] = yield* Effect.gen(function* () {
          yield* registerAcme({
            ok: (scope) => scope.log("all good"),
            parent: (scope) =>
              Effect.gen(function* () {
                const step = yield* Effect.orDie(
                  scope.children.launch({
                    subject: { kind: "acme", name: "ok" },
                    targets: [],
                    inputs: {},
                    place: "parent",
                    step: "ok#1",
                  }),
                )
                yield* Stream.runDrain(scope.children.follow(step.id))
              }),
          })
          const old = yield* launch(workspace, "ok")
          const recent = yield* launch(workspace, "ok")
          const parent = yield* launch(workspace, "parent")
          for (const id of [old, recent, parent]) {
            yield* onDisk(home, id, (it) => it.status === "succeeded")
          }
          const all = yield* first((yield* coreClient).WatchRuns({ parent, limit: 5 }))
          const child = all[0]?.id ?? ""
          yield* onDisk(home, child, (it) => it.status === "succeeded")
          return [old, recent, parent, child] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        // While Daive is stopped, time passes: what ended is dated back.
        const now = Date.now()
        const datedBack = (id: string, days: number) => {
          const path = `${home}/runs/${id}.json`
          const file = JSON.parse(readFileSync(path, "utf8")) as { run: Run }
          const endedAt = now - days * DAY
          writeFileSync(
            path,
            JSON.stringify({ ...file, run: { ...file.run, createdAt: endedAt - 1000, endedAt } }),
          )
        }
        datedBack(old, 40)
        datedBack(parent, 40)
        datedBack(child, 10)
        assert.isTrue(existsSync(`${home}/runs/${old}.log`))

        yield* Effect.gen(function* () {
          const client = yield* coreClient
          const ids = (all: ReadonlyArray<RunSummary>) => all.map((one) => one.id).sort()
          // Kept 30 days: the old one goes; the parent stays with its step, still kept.
          const left = yield* first(client.WatchRuns({ limit: 10 }), (all) =>
            all.every((one) => one.id !== old),
          )
          assert.deepStrictEqual(ids(left), [recent, parent, child].sort())
          // Its file and its log go just after.
          const gone = (path: string) =>
            eventually(
              Effect.sync(() => existsSync(path)),
              (it) => !it,
            )
          assert.isFalse(yield* gone(`${home}/runs/${old}.json`))
          assert.isFalse(yield* gone(`${home}/runs/${old}.log`))
          assert.notInclude(readFileSync(`${home}/runs.json`, "utf8"), old)

          // Kept a week from now on: the family goes together.
          const preferences = yield* first(client.WatchPreferences())
          yield* client.SetPreferences({ patch: { runs: { ...preferences.runs, keepDays: 7 } } })
          const last = yield* first(client.WatchRuns({ limit: 10 }), (all) =>
            all.every((one) => one.id !== parent),
          )
          assert.deepStrictEqual(ids(last), [recent])
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )
})
