import {
  type ActionDef,
  type CatalogSnapshot,
  literal,
  ME_GRANT,
  NO_CHOICES,
  plan,
  type Run,
  type Session,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { conversation as scripted, step } from "@daive/sdk/sandbox"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { PauseTiming } from "../../../src/server/sessions/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HANG_CUE,
  HeldSessions,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { conversation, first, keyOf, movableClock } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository for the run's workspace: slower when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

const FOLDER = SESSION_FOLDER

const HOUR = 3_600_000
/** The time of the app: Claude's limit resets when a test moves it. */
const time = movableClock()

/** Refused for want of quota for an hour, then, sent again, it goes on. */
const REFUSED_ONCE = scripted("refusedOnce", {
  turns: [[step.say("working"), step.quota(HOUR)], [step.say("all done")]],
})

/** The paused turns are looked at every 20 ms, and resume the moment the limit resets. */
const QUICK_PAUSES = Layer.succeed(PauseTiming, {
  every: "20 millis",
  margin: 0,
  atMost: 3,
  afterStart: 0,
})

/**
 * A Daive on a home whose person's folder holds the repository `api`, added as a workspace, where
 * two processes of Claude Code may work at once (`Preferences.sessions.atOnce`).
 */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-turns-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const workspace = (yield* client.AddWorkspace({ path: "~/api" })).id
      const settings = yield* first(client.WatchPreferences())
      yield* client.SetPreferences({ patch: { sessions: { ...settings.sessions, atOnce: 2 } } })
      return yield* test(workspace)
    }).pipe(
      Effect.provide(
        Layer.provide(
          TestApp({ home, conversations: [REFUSED_ONCE] }),
          Layer.merge(QUICK_PAUSES, time.layer),
        ),
      ),
      Effect.scoped,
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The session `id` once `when` holds of it. */
const sessionWhen = (id: string, when: (session: Session) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && when(one)),
    ).pipe(Effect.timeout("10 seconds"))
    const found = all.find((one) => one.id === id)
    if (found === undefined) return yield* Effect.die("No such session.")
    return found
  })

/** A session of mine, in a folder git knows. */
const mine = Effect.flatMap(HeldSessions, (sessions) =>
  sessions.create({ grant: ME_GRANT, cwd: FOLDER }),
)

/** Two sessions of mine that work until `HANG_CUE` happens: every place is taken. */
const fillPlaces = Effect.gen(function* () {
  const client = yield* coreClient
  const working = [yield* mine, yield* mine]
  for (const one of working) yield* client.SendToSession({ id: one.id, text: "hang" })
  for (const one of working) yield* sessionWhen(one.id, (it) => it.status === "running")
  return working
})

/** Lets the sessions that hang finish their turn. */
const finishThem = Effect.gen(function* () {
  const hub = yield* Scripted
  while (!hub.waitedFor.includes(HANG_CUE)) yield* Effect.sleep("5 millis")
  yield* hub.happen(HANG_CUE)
})

/**
 * The kind `talk`: its one action opens a session, sends it `said` and waits for the end of its
 * turn.
 */
const registerTalk = (said = "from the body") =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const say: ActionDef = {
      name: "say",
      label: literal("say"),
      description: literal("say"),
      inputs: [],
      outputs: [],
      bindings: [{ kind: WORKSPACE_KIND }],
      effects: "read",
      issues: [],
    }
    const start: ActionKind["start"] = (scope) =>
      Effect.gen(function* () {
        const session = yield* Effect.orDie(scope.openSession({}))
        yield* Effect.orDie(session.send(said))
        yield* session.watch.pipe(
          Stream.filter(({ event }) => event._tag === "TurnFinished"),
          Stream.runHead,
          Effect.orDie,
        )
      })
    yield* catalog.registerActionKind("talk", {
      kind: "talk",
      label: literal("Talk"),
      definitions: Stream.concat(Stream.make([say]), Stream.never),
      start,
    })
  })

/** Launches `talk:say` on the workspace as the dialog would, planned as it plans. */
const launchTalk = (workspace: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject: Subject = { kind: "talk", name: "say" }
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
    return (yield* client.Launch({ request: planned.request })).run
  })

describe("a turn waits for a place", () => {
  it.live("past the places, mine waits, then starts once one ends; Start now passes", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* fillPlaces

        // The third waits: queued, told how many work, nothing opened for it.
        const third = yield* mine
        yield* client.SendToSession({ id: third.id, text: "in my turn" })
        const waiting = yield* sessionWhen(third.id, (it) => (it.awaitsPlace ?? null) !== null)
        assert.deepStrictEqual(
          [waiting.status, waiting.queued.map((one) => one.text)],
          ["idle", ["in my turn"]],
        )
        assert.deepStrictEqual([waiting.awaitsPlace?.working, waiting.awaitsPlace?.atOnce], [2, 2])
        const { opened } = yield* ClaudeCodeCalls
        assert.isFalse(opened.some((one) => one.sessionId === third.id))

        // Start now: past the places, at once.
        const pressed = yield* mine
        yield* client.SendToSession({ id: pressed.id, text: "right now" })
        yield* sessionWhen(pressed.id, (it) => (it.awaitsPlace ?? null) !== null)
        yield* client.ReleaseQueue({ id: pressed.id, start: true })
        assert.deepStrictEqual(yield* conversation(client.WatchSession({ id: pressed.id })), [
          "UserMessage: right now",
          "AssistantText: echo: right now",
          "TurnFinished",
        ])
        // Nothing queued: nothing to start.
        const refused = yield* Effect.flip(client.ReleaseQueue({ id: pressed.id, start: true }))
        assert.strictEqual(keyOf(refused), "core.sessions.notQueued")
        assert.isNotNull((yield* sessionWhen(third.id, () => true)).awaitsPlace ?? null)

        // A place frees: the one that waited starts, and no longer says it waits.
        yield* finishThem
        assert.deepStrictEqual(yield* conversation(client.WatchSession({ id: third.id })), [
          "UserMessage: in my turn",
          "AssistantText: echo: in my turn",
          "TurnFinished",
        ])
        const started = yield* sessionWhen(third.id, (it) => it.queued.length === 0)
        assert.isNull(started.awaitsPlace ?? null)
      }),
    ),
  )

  it.live("the body of a run never waits for one", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* registerTalk()
        yield* fillPlaces
        const run = yield* launchTalk(workspace)
        const done = yield* first(
          client.WatchRun({ id: run.id }),
          (it: Run) => it.endedAt !== null,
        ).pipe(Effect.timeout("20 seconds"))
        assert.strictEqual(done.status, "succeeded")
        const [session] = done.sessions
        if (session === undefined) return assert.fail("The run opened no session.")
        assert.deepStrictEqual(yield* conversation(client.WatchSession({ id: session })), [
          "UserMessage: from the body",
          "AssistantText: echo: from the body",
          "TurnFinished",
        ])
        yield* finishThem
      }),
    ),
  )

  it.live("a live run's paused turn resumes once due with no place free; mine waits for one", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const paused = (it: Session) => (it.pause ?? null) !== null && !it.live
        yield* registerTalk(`/conversation ${REFUSED_ONCE.id}`)
        yield* fillPlaces

        // Mine, started past the places, then paused for Claude's limit.
        const own = yield* mine
        yield* client.SendToSession({ id: own.id, text: `/conversation ${REFUSED_ONCE.id}` })
        yield* sessionWhen(own.id, (it) => (it.awaitsPlace ?? null) !== null)
        yield* client.ReleaseQueue({ id: own.id, start: true })
        const ownPause = (yield* sessionWhen(own.id, paused)).pause

        // The run's session is paused after mine: its limit resets later.
        const run = yield* launchTalk(workspace)
        const opened = yield* first(
          client.WatchRun({ id: run.id }),
          (it: Run) => it.sessions.length > 0,
        ).pipe(Effect.timeout("20 seconds"))
        const [session] = opened.sessions
        if (session === undefined) return assert.fail("The run opened no session.")
        const runPause = (yield* sessionWhen(session, paused)).pause
        assert.isAtLeast(runPause?.until ?? 0, ownPause?.until ?? Number.POSITIVE_INFINITY)

        // Both are due, every place still taken: the run's turn resumes all the same, and its run
        // ends.
        yield* time.move(HOUR)
        const done = yield* first(
          client.WatchRun({ id: run.id }),
          (it: Run) => it.endedAt !== null,
        ).pipe(Effect.timeout("20 seconds"))
        assert.strictEqual(done.status, "succeeded")
        assert.deepStrictEqual(yield* conversation(client.WatchSession({ id: session })), [
          `UserMessage: /conversation ${REFUSED_ONCE.id}`,
          "AssistantText: working",
          "SessionNotice: core.sessions.quotaPaused",
          "SessionNotice: core.sessions.quotaResumed",
          "UserMessage: continue",
          "AssistantText: all done",
          "TurnFinished",
        ])

        // Mine was due first, and still waits for a place of its own.
        const still = yield* sessionWhen(own.id, () => true)
        assert.isTrue(paused(still))

        // A place frees: mine resumes, and its turn ends.
        yield* finishThem
        yield* sessionWhen(own.id, (it) => it.status === "idle" && (it.pause ?? null) === null)
        assert.deepStrictEqual(
          (yield* conversation(client.WatchSession({ id: own.id }))).slice(-3),
          ["UserMessage: continue", "AssistantText: all done", "TurnFinished"],
        )
      }),
    ),
  )

  it.live("a turn that cannot open once let through ends failed, with why", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* fillPlaces
        // A worktree of no workspace: its process would be refused. Queued, the send answers.
        const lost = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: FOLDER,
          worktree: { path: FOLDER, branch: "abc-12", owned: true },
        })
        yield* client.SendToSession({ id: lost.id, text: "hi" })
        yield* sessionWhen(lost.id, (it) => (it.awaitsPlace ?? null) !== null)
        yield* finishThem
        const end = yield* client.WatchSession({ id: lost.id }).pipe(
          Stream.filter(({ event }) => event._tag === "TurnFinished"),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
        )
        assert.include(
          end.event._tag === "TurnFinished" ? (end.event.error ?? "") : "",
          "worktree of no workspace",
        )
        assert.strictEqual((yield* sessionWhen(lost.id, () => true)).status, "failed")
      }),
    ),
  )
})
