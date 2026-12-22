import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  type ActionDef,
  type CatalogSnapshot,
  literal,
  ME_GRANT,
  NO_CHOICES,
  type Notification,
  type OperationPreview,
  plan,
  type Refused,
  type Run,
  type RunSummary,
  type SessionEntry,
  type Span,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { conversation, coreTools, step } from "@daive/sdk/sandbox"
import { type ActionKind, RunInterrupted, type RunScope } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Layer, Schedule, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { Runs } from "../../../src/server/runs/index.ts"
import { PauseTiming } from "../../../src/server/sessions/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HeldSessions,
  pluginClient,
  TestApp,
} from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import { eventually, first, keyOf, movableClock, TALLY, threadWhen } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Two or three Daives one after the other, on real repositories: more than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** Sleeps ten minutes at most, a note for its wake-up; then, woken, it answers. */
const SLEEPS = conversation("sleepsTenMinutes", {
  turns: [
    [
      step.callDaive(coreTools.sleepUntil, { minutes: 10, note: "look at the build again" }),
      step.say("Asleep."),
    ],
    [step.say("Awake.")],
  ],
})

/** The sleep of the session `id` in the file of `home`, moved by `move` as time would. */
const moveSleep = (home: string, id: string, move: (sleep: Record<string, unknown>) => void) => {
  const path = `${home}/sessions.json`
  const file = JSON.parse(readFileSync(path, "utf8")) as {
    sessions: Array<{ session: { id: string; sleep?: Record<string, unknown> | null } }>
  }
  const sleep = file.sessions.find((one) => one.session.id === id)?.session.sleep
  if (sleep === null || sleep === undefined) throw new Error("Not asleep.")
  move(sleep)
  writeFileSync(path, JSON.stringify(file))
}

const HOUR = 60 * 60 * 1000

/** Refused for want of quota, the limit resets in an hour; then it goes on. */
const REFUSED_ONCE = conversation("refusedOnce", {
  turns: [[step.say("working"), step.quota(HOUR)], [step.say("all done")]],
})

/** Refused for want of quota, the limit resets in an hour; then a long turn. */
const REFUSED_THEN_LONG = conversation("refusedThenLong", {
  turns: [
    [step.say("working"), step.quota(HOUR)],
    [step.wait(30_000), step.say("all done")],
  ],
})

/** Two tasks in the background that never end, and the turn that started them ends. */
const TWO_WATCHES = conversation("twoWatches", {
  turns: [
    [
      step.task({
        kind: "monitor",
        label: "Watch the checks",
        steps: [step.waitCue({ name: "never" })],
      }),
      step.task({ kind: "shell", label: "pnpm dev", steps: [step.waitCue({ name: "never" })] }),
      step.say("Both run in the background."),
    ],
    [step.say("Noted.")],
  ],
})

/** An agent in the background that calls a tool and answers, then ends. */
const AGENT_ENDS = conversation("agentEnds", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Find flaky tests",
        steps: [
          step.tool({ tool: "Grep", input: { pattern: "retry" }, result: "3 matches" }),
          step.say("Two tests are flaky."),
        ],
        end: { state: "done", summary: "Two tests are flaky." },
      }),
      step.say("It looks."),
    ],
  ],
})

/** How long a Daive that restarted resumes no paused turn, in these tests. */
const AFTER_START_MS = 1_500

/**
 * A Daive that restarts an hour later, the limit reset: the paused turns looked at every 20 ms and
 * resumed at once, but not in the first moments of a Daive: the time a run's kind has to follow it
 * again.
 */
const LIMIT_RESET = Layer.merge(
  Layer.succeed(PauseTiming, {
    every: "20 millis",
    margin: 0,
    atMost: 3,
    afterStart: AFTER_START_MS,
  }),
  movableClock(HOUR).layer,
)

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
          const working = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Working" })
          const quiet = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Quiet" })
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
          // What waited for the cut turn is kept, and not sent by itself: it waits for my word.
          assert.deepStrictEqual(
            back.queued.map((one) => one.text),
            ["queued"],
          )
          assert.isTrue(back.queueKept)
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
    "keeps a turn paused for the usage limit, and resumes it once the first minute passed",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home, conversations: [REFUSED_ONCE] })

        // Paused by a Daive that resumes a minute past the reset: it stops before then.
        const [id, pause] = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Paused" })
          yield* sessions.send(session.id, "/conversation refusedOnce")
          const paused = yield* eventually(sessions.get(session.id), (now) => now.pause != null)
          assert.strictEqual(paused.status, "running")
          return [session.id, paused.pause] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        const startedAt = Date.now() + HOUR
        yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          // Its turn still waits, its pause as it was, its process closed.
          const back = yield* sessions.get(id)
          assert.deepStrictEqual([back.status, back.pause, back.live], ["running", pause, false])
          const ends = yield* sessions.watch(id).pipe(
            Stream.takeUntil((entry) => entry.event._tag === "TurnFinished" && !entry.rebuilt),
            Stream.runCollect,
            Effect.timeout("10 seconds"),
          )
          // It says again until when, then goes on by itself, never in the first minute.
          const told = ends
            .filter((entry) => !entry.rebuilt)
            .map((entry) =>
              entry.event._tag === "SessionNotice" ? keyOf(entry.event.text) : entry.event._tag,
            )
          assert.deepStrictEqual(told, [
            "core.sessions.quotaPaused",
            "core.sessions.quotaResumed",
            "UserMessage",
            "AssistantText",
            "TurnFinished",
          ])
          const resumed = ends.find(
            (entry) =>
              entry.event._tag === "SessionNotice" &&
              keyOf(entry.event.text) === "core.sessions.quotaResumed",
          )
          assert.isAtLeast(resumed?.at ?? 0, startedAt + AFTER_START_MS)
          const done = yield* eventually(sessions.get(id), (now) => now.status === "idle")
          assert.deepStrictEqual([done.status, done.pause ?? null], ["idle", null])
        }).pipe(Effect.provide(Layer.provide(daive, LIMIT_RESET)), Effect.scoped)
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
          const session = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: folder,
            title: "Costs",
          })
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

  it.live(
    "says the tasks a restart cut at each opening until my next message, and never after",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home, conversations: [TWO_WATCHES] })
        const CUT = "core.sessions.tasksCutByRestart"
        /** What Daive says of `id` at its opening: its notices, as their keys and counts. */
        const toldAtOpening = (id: string) =>
          Effect.gen(function* () {
            const sessions = yield* HeldSessions
            const back = yield* sessions.get(id)
            assert.deepStrictEqual([back.background ?? 0, back.live], [0, false])
            // What it reads back and says at once; nothing more comes, nothing works.
            const entries = yield* sessions
              .watch(id)
              .pipe(Stream.interruptWhen(Effect.sleep("500 millis")), Stream.runCollect)
            return entries
              .filter((entry) => !entry.rebuilt && entry.event._tag === "SessionNotice")
              .map((entry) =>
                entry.event._tag === "SessionNotice" && "key" in entry.event.text
                  ? [entry.event.text.key, entry.event.text.params?.count]
                  : null,
              )
          })

        const id = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Cut" })
          yield* sessions.send(session.id, "/conversation twoWatches")
          yield* eventually(
            sessions.get(session.id),
            (it) => it.background === 2 && it.status === "idle",
          )
          return session.id
        }).pipe(Effect.provide(daive), Effect.scoped)

        // Daive saw no end: it says how many, at each opening, until I write.
        for (let restart = 0; restart < 2; restart++) {
          const told = yield* toldAtOpening(id).pipe(Effect.provide(daive), Effect.scoped)
          assert.deepStrictEqual(told, [[CUT, 2]])
        }
        yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const ended = yield* sessions.watch(id).pipe(
            Stream.filter((entry) => entry.event._tag === "TurnFinished" && !entry.rebuilt),
            Stream.take(1),
            Stream.runCollect,
            Effect.forkScoped,
          )
          yield* sessions.send(id, "go on")
          yield* Fiber.join(ended)
        }).pipe(Effect.provide(daive), Effect.scoped)
        // My message said it was read: never again.
        assert.deepStrictEqual(
          yield* toldAtOpening(id).pipe(Effect.provide(daive), Effect.scoped),
          [],
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "reads the thread of a subagent again after a restart, from what Claude Code kept",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home, conversations: [AGENT_ENDS] })
        const whole = [
          "UserMessage: Find flaky tests",
          "ToolUse",
          "ToolResult: 3 matches",
          "AssistantText: Two tests are flaky.",
        ]

        const [id, task] = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const client = yield* coreClient
          const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Agent" })
          yield* sessions.send(session.id, "/conversation agentEnds")
          const ended = yield* first(client.WatchSessionTasks({ id: session.id }), (change) =>
            change.put.some((one) => one.label === "Find flaky tests" && one.state === "done"),
          )
          const agent = ended.put.find((one) => one.label === "Find flaky tests")
          if (agent === undefined) return yield* Effect.die("no agent")
          return [session.id, agent.id] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        // Daive kept nothing of it: Claude Code did.
        const read = yield* Effect.gen(function* () {
          const client = yield* coreClient
          return yield* threadWhen(client.WatchSessionTask({ id, task }), () => true)
        }).pipe(Effect.provide(daive), Effect.scoped)
        assert.deepStrictEqual(read, whole)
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
        const one = yield* sessions.create({
          grant: ME_GRANT,
          cwd: folder,
          title: "What I first asked",
        })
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
            const old = yield* Effect.flip(
              client.AnswerWait({ run: id, wait: asked, answer: { _tag: "Confirm", allow: true } }),
            )
            assert.strictEqual(keyOf(old), "core.run.noSuchWait")
            const confirm = again.waits.find((wait) => wait._tag === "Confirm")
            yield* client.AnswerWait({
              run: id,
              wait: confirm?.id ?? "",
              answer: { _tag: "Confirm", allow: true },
            })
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

  it.live("a run cut while it sleeps until a time still waits for that time, then succeeds", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        /** Sleeps until `at`, unless a first call set its time already. */
        const nap = (at: number) => (scope: RunScope) =>
          Effect.asVoid(scope.sleepUntil({ id: "nap", at, reason: literal("Later") }))
        const [id, until] = yield* Effect.gen(function* () {
          const at = Date.now() + 5_000
          yield* registerAcme({ nap: nap(at) })
          const id = yield* launch(workspace, "nap")
          const waiting = yield* onDisk(home, id, (it) => it.status === "waiting")
          assert.deepStrictEqual(
            waiting.waits.map((wait) => [wait._tag, wait.id, wait._tag === "Kind" && wait.until]),
            [["Kind", "nap", at]],
          )
          assert.isFalse(waiting.waitingForMe)
          return [id, at] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          // Cut by the stop, never by its finalizer: still waiting, until the same time.
          const back = yield* runWhen(id)
          assert.deepStrictEqual(
            [back.status, back.waits.map((wait) => wait._tag === "Kind" && wait.until)],
            ["waiting", [until]],
          )
          // Followed again, its body asks for a later time: the first one holds.
          yield* registerAcme({ nap: nap(until) }, { reattach: nap(Date.now() + 60 * 60_000) })
          const again = yield* runWhen(id, (it) => it.waits.length === 1)
          assert.deepStrictEqual(
            again.waits.map((wait) => wait._tag === "Kind" && wait.until),
            [until],
          )
          const done = yield* runWhen(id, (it) => it.status === "succeeded")
          assert.deepStrictEqual([done.waits, done.error], [[], null])
          assert.isAtLeast(Date.now(), until)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  /**
   * A kind that talks as an agent does: its body opens a session, sends its message and follows it
   * to the end of its turn; followed again after a restart, it waits for that end.
   */
  const talks = (scope: RunScope) =>
    Effect.gen(function* () {
      const own = yield* Effect.orDie(scope.openSession({ permissionMode: "default" }))
      yield* Effect.orDie(own.send("/conversation refusedOnce"))
      yield* turnEnded(own.watch)
    })
  /** The end of the turn under way in `entries`, a session's conversation, as it comes. */
  const turnEnded = (entries: Stream.Stream<SessionEntry, Refused>) =>
    entries.pipe(
      Stream.filter((entry) => entry.event._tag === "TurnFinished" && !entry.rebuilt),
      Stream.runHead,
      Effect.orDie,
      Effect.asVoid,
    )
  /** A run of `talks` launched, then left once its session's turn waits for the usage limit. */
  const pausedRun = ({ home, workspace }: Restartable, daive: ReturnType<typeof TestApp>) =>
    Effect.gen(function* () {
      yield* registerAcme({ talks })
      const id = yield* launch(workspace, "talks")
      const waiting = yield* onDisk(home, id, (it) => it.waits.some((w) => w._tag === "Limit"))
      const [limit] = waiting.waits
      if (limit?._tag !== "Limit") return yield* Effect.die("no limit")
      const session = yield* (yield* HeldSessions).get(limit.session)
      assert.deepStrictEqual(
        [waiting.status, waiting.waitingForMe, limit.until],
        ["waiting", false, session.pause?.until],
      )
      return [id, limit.session] as const
    }).pipe(Effect.provide(daive), Effect.scoped)

  it.live("a run whose session waits for the usage limit is followed again, and succeeds", () =>
    withHome((restartable) =>
      Effect.gen(function* () {
        const daive = TestApp({ home: restartable.home, conversations: [REFUSED_ONCE] })
        const [id, session] = yield* pausedRun(restartable, daive)

        yield* Effect.gen(function* () {
          // Back, it still waits for the limit, without asking me; its kind follows it again.
          const back = yield* runWhen(id)
          assert.deepStrictEqual(
            [back.status, back.waitingForMe, back.waits.map((w) => w._tag)],
            ["waiting", false, ["Limit"]],
          )
          const sessions = yield* HeldSessions
          yield* registerAcme({ talks }, { reattach: () => turnEnded(sessions.watch(session)) })
          // The turn resumes once the kind had the time to follow it: the run ends with it.
          const done = yield* runWhen(id, (it) => it.status === "succeeded")
          assert.deepStrictEqual([done.waits, done.error], [[], null])
          const after = yield* sessions.get(session)
          assert.deepStrictEqual([after.status, after.pause ?? null], ["idle", null])
        }).pipe(Effect.provide(Layer.provide(daive, LIMIT_RESET)), Effect.scoped)
      }),
    ),
  )

  it.live("a run its kind cannot follow again stops its paused turns, so that none spends", () =>
    withHome((restartable) =>
      Effect.gen(function* () {
        const daive = TestApp({ home: restartable.home, conversations: [REFUSED_ONCE] })
        const [id, session] = yield* pausedRun(restartable, daive)

        yield* Effect.gen(function* () {
          // A script's kind: it has no way to follow a run again.
          yield* registerAcme({ talks })
          const cut = yield* runWhen(id, (it) => it.status === "interrupted")
          assert.deepStrictEqual(
            [keyOf(cut.error), cut.waits],
            ["core.run.interruptedByRestart", []],
          )
          const sessions = yield* HeldSessions
          const stopped = yield* eventually(sessions.get(session), (it) => it.status !== "running")
          assert.deepStrictEqual(
            [stopped.status, stopped.pause ?? null, stopped.stoppedAt !== null],
            ["idle", null, true],
          )
          // Nothing resumes it: no message was sent after the restart.
          yield* Effect.sleep(`${AFTER_START_MS + 300} millis`)
          const entries = yield* sessions.watch(session).pipe(
            Stream.takeUntil((entry) => entry.event._tag === "TurnFinished" && !entry.rebuilt),
            Stream.runCollect,
            Effect.timeout("5 seconds"),
          )
          assert.isFalse(
            entries.some((entry) => entry.event._tag === "UserMessage" && !entry.rebuilt),
          )
        }).pipe(Effect.provide(Layer.provide(daive, LIMIT_RESET)), Effect.scoped)
      }),
    ),
  )

  it.live("a run given up after its turn resumed stops that turn, so that none spends", () =>
    withHome((restartable) =>
      Effect.gen(function* () {
        const daive = TestApp({ home: restartable.home, conversations: [REFUSED_THEN_LONG] })
        const talksLong = (scope: RunScope) =>
          Effect.gen(function* () {
            const own = yield* Effect.orDie(scope.openSession({ permissionMode: "default" }))
            yield* Effect.orDie(own.send("/conversation refusedThenLong"))
            yield* turnEnded(own.watch)
          })
        const [id, session] = yield* Effect.gen(function* () {
          yield* registerAcme({ talks: talksLong })
          const id = yield* launch(restartable.workspace, "talks")
          const waiting = yield* onDisk(restartable.home, id, (it) =>
            it.waits.some((w) => w._tag === "Limit"),
          )
          const [limit] = waiting.waits
          if (limit?._tag !== "Limit") return yield* Effect.die("no limit")
          return [id, limit.session] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          // Its kind's plugin is not back yet when the turn resumes: the turn is under way.
          const sessions = yield* HeldSessions
          yield* Effect.sleep(`${AFTER_START_MS} millis`)
          const resumed = yield* eventually(
            sessions.get(session),
            (it) => it.status === "running" && (it.pause ?? null) === null,
          )
          assert.deepStrictEqual([resumed.status, resumed.pause ?? null], ["running", null])
          // The run follows its session: its limit fell with the pause, and it is not given up yet.
          const following = yield* runWhen(id, (it) => it.waits.length === 0)
          assert.deepStrictEqual(
            [following.status, following.waits, following.error],
            ["running", [], null],
          )
          // It comes back unable to follow the run: the run is given up, its turn stopped.
          yield* registerAcme({ talks: talksLong })
          const cut = yield* runWhen(id, (it) => it.status === "interrupted")
          assert.strictEqual(keyOf(cut.error), "core.run.interruptedByRestart")
          const stopped = yield* eventually(sessions.get(session), (it) => it.status !== "running")
          assert.deepStrictEqual([stopped.status, stopped.stoppedAt !== null], ["idle", true])
        }).pipe(Effect.provide(Layer.provide(daive, LIMIT_RESET)), Effect.scoped)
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

  it.live(
    "keeps a sleep and its note; its deadline passed while Daive was off wakes it, a day late oversleeps",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home, conversations: [SLEEPS] })

        // Three sessions fall asleep; the Daive stops.
        const ids = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          return yield* Effect.forEach(["late", "overslept", "armed"], (title) =>
            Effect.gen(function* () {
              const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title })
              yield* sessions.send(session.id, "/conversation sleepsTenMinutes")
              yield* eventually(sessions.get(session.id), (now) => now.sleep?.state === "asleep")
              return session.id
            }),
          )
        }).pipe(Effect.provide(daive), Effect.scoped)
        const [late, overslept, armed] = ids
        if (late === undefined || overslept === undefined || armed === undefined) return
        assert.include(readFileSync(`${home}/sessions.json`, "utf8"), "look at the build again")
        // While it was off: one deadline passed a minute ago, one more than a day ago; one sleep
        // was still armed, its turn cut.
        const now = Date.now()
        moveSleep(home, late, (sleep) => {
          sleep.deadline = now - 60_000
          sleep.since = now - 120_000
        })
        moveSleep(home, overslept, (sleep) => {
          sleep.deadline = now - 25 * 3_600_000
          sleep.since = now - 26 * 3_600_000
        })
        moveSleep(home, armed, (sleep) => {
          sleep.state = "armed"
          sleep.since = null
        })

        yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          // The late one wakes alone, with its note, saying how late.
          const woke = yield* sessions.watch(late).pipe(
            Stream.filter((entry) => !entry.rebuilt && entry.event._tag === "UserMessage"),
            Stream.runHead,
            Effect.timeout("10 seconds"),
          )
          const text =
            woke._tag === "Some" && woke.value.event._tag === "UserMessage"
              ? woke.value.event.text
              : ""
          assert.include(text, "Why now: the deadline passed (1 minute)")
          assert.include(text, "Your note: look at the build again")
          yield* eventually(
            sessions.get(late),
            (one) => (one.sleep ?? null) === null && one.status === "idle",
          )
          // The one a day late waits for me, and I am told.
          const late2 = yield* eventually(
            sessions.get(overslept),
            (one) => one.sleep?.state === "overslept",
          )
          assert.strictEqual(late2.status, "idle")
          const client = yield* coreClient
          yield* first(client.WatchNotifications(), (all: ReadonlyArray<Notification>) =>
            all.some((one) => one.kind === "session.overslept"),
          )
          // The armed one no longer sleeps.
          assert.strictEqual((yield* sessions.get(armed)).sleep ?? null, null)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "a due sleep starts once, an overslept one waits for me, an event of while it was off wakes",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home, plugins: [TALLY], conversations: [SLEEPS] })

        // Three sessions fall asleep; a tick is added, which none waits for yet; the Daive stops.
        const ids = yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const ids = yield* Effect.forEach(["due", "overslept", "event"], (title) =>
            Effect.gen(function* () {
              const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title })
              yield* sessions.send(session.id, "/conversation sleepsTenMinutes")
              yield* eventually(sessions.get(session.id), (now) => now.sleep?.state === "asleep")
              return session.id
            }),
          )
          yield* (yield* pluginClient(Tally)).Record({
            name: "tick.added",
            id: 3,
            data: { parity: "odd" },
          })
          return ids
        }).pipe(Effect.provide(daive), Effect.scoped)
        const [due, overslept, onEvent] = ids
        if (due === undefined || overslept === undefined || onEvent === undefined) return
        const now = Date.now()
        // Due when Daive stopped, its message not sent yet.
        moveSleep(home, due, (sleep) => {
          sleep.state = "due"
          sleep.wake = { _tag: "Deadline", lateMs: 0, why: "onTime" }
        })
        // Already overslept when Daive stopped.
        moveSleep(home, overslept, (sleep) => {
          sleep.state = "overslept"
          sleep.deadline = now - 25 * 3_600_000
          sleep.since = now - 26 * 3_600_000
          sleep.wake = { _tag: "Deadline", lateMs: 25 * 3_600_000, why: "off" }
        })
        // It waited for the tick, recorded after it fell asleep: what it heard is read again.
        moveSleep(home, onEvent, (sleep) => {
          sleep.until = { name: "tally.tick.added", entity: null, where: "" }
        })

        yield* Effect.gen(function* () {
          const sessions = yield* HeldSessions
          const client = yield* coreClient
          const wakes = (id: string) =>
            sessions.watch(id).pipe(
              Stream.interruptWhen(Effect.sleep("500 millis")),
              Stream.runCollect,
              Effect.map((all) =>
                [...all].flatMap(({ event }) =>
                  event._tag === "UserMessage" && event.text.startsWith("<daive-wake")
                    ? [event.text]
                    : [],
                ),
              ),
            )
          // The due one starts, once.
          yield* eventually(
            sessions.get(due),
            (one) => (one.sleep ?? null) === null && one.status === "idle",
          )
          const dueWakes = yield* wakes(due)
          assert.strictEqual(dueWakes.length, 1)
          assert.include(dueWakes[0], "Why now: the deadline passed (10 minutes)")
          // The one woken by the tick, from where it listened.
          yield* eventually(
            sessions.get(onEvent),
            (one) => (one.sleep ?? null) === null && one.status === "idle",
          )
          const eventWakes = yield* wakes(onEvent)
          assert.strictEqual(eventWakes.length, 1)
          assert.include(eventWakes[0], "Why now: tally.tick.added")
          // The overslept one waits for me; then I wake it.
          assert.strictEqual((yield* sessions.get(overslept)).sleep?.state, "overslept")
          assert.deepStrictEqual(yield* wakes(overslept), [])
          assert.strictEqual((yield* sessions.get(overslept)).sleep?.state, "overslept")
          yield* client.WakeSession({ id: overslept })
          yield* eventually(
            sessions.get(overslept),
            (one) => (one.sleep ?? null) === null && one.status === "idle",
          )
          const mine = yield* wakes(overslept)
          assert.strictEqual(mine.length, 1)
          assert.include(mine[0], "Daive was not running: this is 25 hours late.")
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "keeps when Daive ran: the spans before it, those of the last 14 days only, and its own",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const daive = TestApp({ home })
        const now = Date.now()
        const old: Span = { from: now - 21 * DAY, to: now - 20 * DAY, after: null }
        const recent: Span = { from: now - 13 * DAY, to: now - 13 * DAY + HOUR, after: "asleep" }
        // A clock of an older Daive, which kept two spans.
        yield* fs.writeFileString(
          `${home}/clock.json`,
          JSON.stringify({ version: 2, last: {}, presence: [old, recent] }),
        )
        /** When Daive ran, once `when` holds of it. */
        const presence = (when: (spans: ReadonlyArray<Span>) => boolean) =>
          Effect.flatMap(coreClient, (client) =>
            eventually(client.ListPresence({ days: 14 }), when),
          )
        /** When the clock last said its presence changed, once it said it. */
        const changedAt = Effect.flatMap(coreClient, (client) =>
          first(client.WatchClock(), (view) => view.presenceChangedAt !== null).pipe(
            Effect.map((view) => view.presenceChangedAt ?? 0),
            Effect.timeout("5 seconds"),
          ),
        )

        const firstRun = yield* Effect.gen(function* () {
          const spans = yield* presence((all) => all.length === 2)
          // Older than 14 days: gone. Its own span begins after Daive was not running.
          assert.deepStrictEqual(spans[0], recent)
          assert.strictEqual(spans[1]?.after, "off")
          const at = yield* changedAt
          assert.strictEqual(at, spans[1]?.from)
          // One day only: its own span.
          const client = yield* coreClient
          const today = yield* client.ListPresence({ days: 1 })
          assert.deepStrictEqual(
            today.map((span) => span.from),
            [spans[1]?.from],
          )
          return { span: spans[1], at }
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const spans = yield* presence((all) => all.length === 3)
          assert.deepStrictEqual(spans[0], recent)
          // The span of the Daive before is kept, as far as it went.
          assert.strictEqual(spans[1]?.from, firstRun.span?.from)
          assert.isAtLeast(spans[1]?.to ?? 0, firstRun.span?.to ?? 0)
          assert.strictEqual(spans[2]?.after, "off")
          assert.isAbove(yield* changedAt, firstRun.at)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )
})

describe("a run's steps across a restart of Daive", () => {
  /** The steps of the run `parent`, as the runs keep them. */
  const stepsOf = (parent: string) =>
    Effect.map(
      Effect.flatMap(Runs, (runs) => first(runs.changes({ parent, limit: 50 }))),
      (listed) => listed.map((one) => one.id),
    )

  /**
   * A flow takes one step, `work#1`, once, and follows it; a run of `work` is the step. What the
   * kind does when it is entered again (resumed or followed again) is the same for the flow: it
   * takes its step back, resumes it when a restart cut it, and follows it to the end.
   */
  const flowOf = (
    step: (scope: RunScope) => Effect.Effect<void>,
    taken: Array<string> = [],
  ): {
    readonly start: Body
    readonly again: (scope: RunScope) => Effect.Effect<void>
  } => {
    const again = (scope: RunScope) =>
      Effect.gen(function* () {
        if (scope.run.subject.name === "work") return yield* step(scope)
        yield* scope.wait({ id: "steps", reason: literal("Its step"), forMe: false })
        const child = yield* scope.children
          .launch({
            subject: { kind: "acme", name: "work" },
            targets: [],
            inputs: {},
            place: "parent",
            step: "work#1",
            once: true,
          })
          .pipe(Effect.orDie)
        taken.push(child.id)
        if (child.status === "interrupted") yield* Effect.orDie(scope.children.resume(child.id))
        yield* Stream.runDrain(scope.children.follow(child.id))
        yield* scope.unwait("steps")
      })
    return { start: again, again }
  }

  it.live("a stop between a step's launch and its journal leaves one step, taken back", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        const [flow, first] = yield* Effect.gen(function* () {
          // The first body launches its step and is cut before it writes anything of it.
          const { start } = flowOf(() => Effect.never)
          yield* registerAcme({ flow: start, work: start })
          const id = yield* launch(workspace, "flow")
          const [step] = yield* eventually(stepsOf(id), (all) => all.length === 1)
          yield* runWhen(step ?? "", (it) => it.status === "running")
          yield* onDisk(home, step ?? "", (it) => it.status === "running")
          yield* onDisk(home, id, (it) => it.status === "waiting")
          return [id, step ?? ""] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const client = yield* coreClient
          const taken: Array<string> = []
          const { start, again } = flowOf((scope) => scope.log("the step goes on"), taken)
          yield* registerAcme({ flow: start, work: start }, { reattach: again, resume: again })
          // Followed again, and the step it launched is taken back, never a second one.
          const done = yield* runWhen(flow, (it) => it.status === "succeeded")
          assert.deepStrictEqual(done.waits, [])
          assert.deepStrictEqual(taken, [first])
          assert.deepStrictEqual(yield* stepsOf(flow), [first])
          // The step itself was cut by the restart and went on where it was: resumed once.
          assert.strictEqual((yield* runWhen(first)).status, "succeeded")
          const chunks = yield* client.WatchRunLog({ id: first, from: 0 }).pipe(
            Stream.takeUntil((chunk) => chunk.text.includes("the step goes on")),
            Stream.runCollect,
            Effect.timeout("10 seconds"),
          )
          assert.strictEqual(chunks.map((chunk) => chunk.text).join(""), "the step goes on\n")
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live("a step cut in its question goes on with its parent, and asks it once", () =>
    withHome(({ home, workspace, daive }) =>
      Effect.gen(function* () {
        const [flow, first, asked] = yield* Effect.gen(function* () {
          const { start } = flowOf((scope) => scope.confirm({ preview: PREVIEW }))
          yield* registerAcme({ flow: start, work: start })
          const id = yield* launch(workspace, "flow")
          const [step] = yield* eventually(stepsOf(id), (all) => all.length === 1)
          const asking = yield* onDisk(home, step ?? "", (it) =>
            it.waits.some((wait) => wait._tag === "Confirm"),
          )
          yield* onDisk(home, id, (it) => it.waits.some((wait) => wait._tag === "Child"))
          return [
            id,
            step ?? "",
            asking.waits.find((wait) => wait._tag === "Confirm")?.id ?? "",
          ] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const client = yield* coreClient
          const taken: Array<string> = []
          // The step asks its question again after a restart; the flow only follows it.
          const { start, again } = flowOf((scope) => scope.confirm({ preview: PREVIEW }), taken)
          yield* registerAcme({ flow: start, work: start }, { reattach: again, resume: again })
          const question = yield* runWhen(first, (it) =>
            it.waits.some((wait) => wait._tag === "Confirm" && wait.id !== asked),
          )
          const parent = yield* runWhen(flow, (it) =>
            it.waits.some((wait) => wait._tag === "Child"),
          )
          // One card, the step's: its parent holds the one line that says so.
          assert.deepStrictEqual(
            question.waits.map((wait) => wait._tag),
            ["Confirm"],
          )
          assert.deepStrictEqual(
            parent.waits.map((wait) => wait._tag).filter((tag) => tag !== "Kind"),
            ["Child"],
          )
          assert.deepStrictEqual(yield* stepsOf(flow), [first])
          const confirm = question.waits.find((wait) => wait._tag === "Confirm")
          yield* client.AnswerWait({
            run: first,
            wait: confirm?.id ?? "",
            answer: { _tag: "Confirm", allow: true },
          })
          yield* runWhen(first, (it) => it.status === "succeeded")
          const done = yield* runWhen(flow, (it) => it.status === "succeeded")
          assert.deepStrictEqual([done.waits, yield* stepsOf(flow)], [[], [first]])
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )
})
