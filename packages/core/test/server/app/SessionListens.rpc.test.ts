import { readFileSync, writeFileSync } from "node:fs"
import {
  type ActionDef,
  Allow,
  type CatalogSnapshot,
  type EventKind,
  isEnded,
  literal,
  NO_CHOICES,
  parseEventLetter,
  plan,
  type Run,
  type Session,
  type SessionListen,
  type Subject,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  type Workspace,
} from "@daive/sdk/contracts"
import { conversation, coreTools, step } from "@daive/sdk/sandbox"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Deferred, Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { EventKinds, Events } from "../../../src/server/events/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import { coreClient, Scripted, TestApp } from "../../../src/testing/index.ts"
import { conversation as conversationOf, first, taskLabelled, tasksWhen } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories, and letters that gather for 2 s: slower than the default 5 s.
vi.setConfig({ testTimeout: 60_000 })

/**
 * What a session hears of the events while it is active, over WebSocket, the real app on a
 * temporary home, its Claude Code scripted. As the plugin `probe`, the test registers a kind of
 * target (things, in the workspace `api`), a kind of event about them (`probe.thing.conflicts`), and
 * a kind of action whose run opens one session that listens to it, then holds the run under way
 * until the test lets it end.
 */
const withApp = <A, E, R>(test: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    Object.assign(setup, DEFAULT_SETUP)
    const home = yield* homeWithRepo
    return yield* onApp(test).pipe(Effect.provide(TestApp({ home, conversations: CONVERSATIONS })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/**
 * Two Daives one after the other on one home: `before` on the first, then `between` on what it
 * left in the home (Daive stopped), then `after` on the second, a Daive that restarted.
 */
const restarted = <A, B, E, R>(
  before: () => Effect.Effect<A, E, R>,
  between: (home: string, it: A) => void,
  after: (it: A) => Effect.Effect<B, E, R>,
) =>
  Effect.gen(function* () {
    Object.assign(setup, DEFAULT_SETUP)
    const home = yield* homeWithRepo
    const daive = TestApp({ home, conversations: CONVERSATIONS })
    const it = yield* onApp(before).pipe(Effect.provide(daive), Effect.scoped)
    between(home, it)
    return yield* onApp(() => after(it)).pipe(Effect.provide(daive), Effect.scoped)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Writes `patch` into the session `id` as `sessions.json` of `home` keeps it, Daive stopped. */
const editSession = (home: string, id: string, patch: Readonly<Record<string, unknown>>) => {
  const path = `${home}/sessions.json`
  const file = JSON.parse(readFileSync(path, "utf8")) as {
    sessions: Array<{ session: Record<string, unknown> & { id: string } }>
  }
  const kept = file.sessions.find((one) => one.session.id === id)
  if (kept === undefined) throw new Error("No such session kept.")
  Object.assign(kept.session, patch)
  writeFileSync(path, JSON.stringify(file))
}

const homeWithRepo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-listens-" }))
  yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
  yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
  return `${root}/home`
})

const onApp = <A, E, R>(test: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const known = yield* first(client.WatchWorkspaces())
    const id =
      known.find((one: Workspace) => one.path.endsWith("/api"))?.id ??
      (yield* client.AddWorkspace({ path: "~/api" })).id
    yield* first(client.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
      all.some((one) => one.id === id),
    )
    yield* registerProbe(id)
    return yield* test()
  })

const thingKind = (workspace: string): TargetKind<{ readonly id: string }> => ({
  kind: "thing",
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({
    id,
    label: `thing#${id}`,
    title: `Thing ${id}`,
    url: null,
    href: null,
    name: `thing-${id}`,
  }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace }),
})

const THING: TargetRef = { kind: "probe.thing", id: "1" }
const CONFLICTS = "probe.thing.conflicts"

const CONFLICTS_KIND: EventKind = {
  name: CONFLICTS,
  owner: "probe",
  label: literal("Has conflicts"),
  description: "A thing started to conflict.",
  data: { record: { note: "text" } },
  entity: "probe.thing",
  version: 1,
}

const LISTEN: SessionListen = {
  id: `${CONFLICTS}>`,
  on: CONFLICTS,
  where: "",
  say: "{{ target }} now conflicts. {{ note }}",
  offer: null,
}

/** What lets the run of the test end: its body waits on it once its session answered. */
const hold = { until: null as Deferred.Deferred<void> | null }

/**
 * What the next run of `watch` does: the conversation its session plays, whether its body then
 * waits for my reply (a verdict `blocked`), whether its session is offered subagents, whether it
 * may sleep.
 */
const DEFAULT_SETUP = {
  conversation: "probe-hears",
  blocked: false,
  subagents: false,
  canSleep: false,
}
const setup = { ...DEFAULT_SETUP }

const definition = (name: string): ActionDef => ({
  name,
  label: literal(`The ${name}`),
  description: literal(`What ${name} does.`),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "probe.thing" }],
  effects: "read",
  issues: [],
})

/** The kind `listener`: its run opens one session that listens, and stays under way until let go. */
const listenerKind: ActionKind = {
  kind: "listener",
  label: literal("Listener"),
  definitions: Stream.concat(Stream.make([definition("watch")]), Stream.never),
  start: (scope) =>
    Effect.gen(function* () {
      const session = yield* Effect.orDie(
        scope.openSession({
          listens: [LISTEN],
          ...(setup.subagents ? { subagents: true } : {}),
          ...(setup.canSleep ? { canSleep: true } : {}),
        }),
      )
      yield* Effect.orDie(session.send(`/conversation ${setup.conversation}`))
      if (setup.blocked) yield* scope.waitForReply(session.id, literal("Blocked."))
      const until = hold.until
      if (until !== null) yield* Deferred.await(until)
    }),
}

/** The kind `helper`, whose `fix` works as a subagent on a thing. */
const helperKind: ActionKind = {
  kind: "helper",
  label: literal("Helper"),
  definitions: Stream.concat(Stream.make([definition("fix")]), Stream.never),
  subagent: {
    look: (def) =>
      Effect.succeed({
        label: `The ${def.name}`,
        description: `What ${def.name} does.`,
        maxTurns: 5,
      }),
    brief: (def) => Effect.succeed(`I am ${def.name}.`),
  },
  start: () => Effect.void,
}

const registerProbe = (workspace: string) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    yield* catalog.registerActionKind("probe", listenerKind)
    yield* catalog.registerActionKind("probe", helperKind)
    yield* (yield* EventKinds).declare("probe", [CONFLICTS_KIND])
  })

/** Claude answers its first message, then each letter. */
const HEARS = conversation("probe-hears", {
  turns: [[step.say("Working.")], [step.say("Heard it.")], [step.say("Again.")]],
})

/** Its first turn waits long enough for me to stop it. */
const LONG = conversation("probe-long", {
  turns: [[step.wait(30_000), step.say("Done.")], [step.say("Heard it.")]],
})

/** Its first turn fails. */
const FAILS = conversation("probe-fails", {
  turns: [[step.fail("It broke.")], [step.say("Heard it.")]],
})

/** It falls asleep for half an hour, on nothing but its deadline. */
const SLEEPS = conversation("probe-sleeps", {
  turns: [
    [
      step.callDaive(coreTools.sleepUntil, { minutes: 30, note: "look again" }),
      step.say("Asleep."),
    ],
    [step.say("Heard it.")],
  ],
})

/** The label of the task of `fix` the conversations below start. */
const FIX_LABEL = "Fix the thing"

/** Claude calls `fix` as a subagent, asking for the background, then says it is back. */
const CALLS_FIX = conversation("probe-calls-fix", {
  turns: [
    [
      step.task({
        kind: "agent",
        agent: "fix",
        label: FIX_LABEL,
        prompt: "Fix it.",
        background: true,
        steps: [step.say("Fixed.")],
        end: { state: "done", summary: "Fixed." },
      }),
      step.say("Back."),
    ],
    [step.say("Heard it.")],
  ],
})

/** Claude calls `fix` in the background, which works until the cue `fixed`. */
const FIX_WORKS = conversation("probe-fix-works", {
  turns: [
    [
      step.task({
        kind: "agent",
        agent: "fix",
        label: FIX_LABEL,
        prompt: "Fix it.",
        background: true,
        steps: [step.waitCue({ name: "fixed" }), step.say("Fixed.")],
        end: { state: "done", summary: "Fixed." },
      }),
      step.say("It works on it."),
    ],
    [step.say("Heard it.")],
  ],
})

const CONVERSATIONS = [HEARS, LONG, FAILS, SLEEPS, CALLS_FIX, FIX_WORKS]

const WATCH: Subject = { kind: "listener", name: "watch" }

/** Launches `watch` on the thing as the launch dialog does; its run, and the session it opened. */
const start = Effect.gen(function* () {
  const client = yield* coreClient
  const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === subjectKey(WATCH)),
  )
  const launchable = snapshot.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(WATCH),
  )
  if (launchable === undefined) return yield* Effect.die("unknown subject")
  const found = yield* client.ListTargets({ refs: [THING] })
  const planned = plan({
    launchable,
    targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
    kinds: snapshot.targetKinds,
    workspaces: yield* first(client.WatchWorkspaces()),
    reads: {},
    choices: NO_CHOICES,
  })
  if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
  const { run } = yield* client.Launch({ request: planned.request })
  const opened = yield* first(
    client.WatchRun({ id: run.id }),
    (one: Run) => one.sessions.length > 0,
  )
  return { run: run.id, session: opened.sessions[0] ?? "" }
})

/** `start`, once the first answer of its session is over: what it hears now comes after. */
const launch = Effect.gen(function* () {
  const client = yield* coreClient
  const launched = yield* start
  yield* conversationOf(client.WatchSession({ id: launched.session }), 1)
  return launched
})

/** The request the session `id` waits on, once it waits on one. */
const waitingOn = (id: string) =>
  Effect.map(
    sessionWhen(id, (one) => one.pending.length > 0),
    (one) => one.pending[0],
  )

/** The run `id` once `when` accepts it. */
const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchRun({ id }), when))

/**
 * The letter of the events of `session`, posted, that waits for my next message: it is still
 * there, and no turn took it, a moment later.
 */
const keptForNext = (session: string) =>
  Effect.gen(function* () {
    const posted = yield* sessionWhen(session, (one) => eventsLetterOf(one) !== undefined)
    assert.isFalse(eventsLetterOf(posted)?.alone, "it waits for my next message")
    yield* Effect.sleep("2 seconds")
    const later = yield* sessionWhen(session, () => true)
    assert.isFalse(eventsLetterOf(later)?.alone)
    assert.isUndefined(later.listenedTo, "no turn took it")
    return later
  })

/** Something happens to the thing `id`, as its plugin records it. */
const happen = (
  id: string,
  more: {
    readonly trust?: "own" | "outside"
    readonly byDaive?: true
    readonly session?: string
  } = {},
) =>
  Effect.gen(function* () {
    yield* (yield* Events).dispatch({
      name: CONFLICTS,
      data: { note: "Fix it now" },
      source: { owner: "probe", ...(more.session === undefined ? {} : { session: more.session }) },
      trust: more.trust ?? "own",
      entity: { kind: "probe.thing", id },
      ...(more.byDaive === undefined && more.session === undefined
        ? {}
        : {
            scope: {
              ...(more.byDaive === undefined ? {} : { byDaive: true as const }),
              ...(more.session === undefined ? {} : { session: more.session }),
            },
          }),
    })
  })

const sessionWhen = (id: string, when: (session: Session) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && when(one)),
    )
    const found = all.find((one) => one.id === id)
    if (found === undefined) return yield* Effect.die("No such session.")
    return found
  })

/** The messages the session `id` was sent, up to the end of its `turns`-th turn. */
const sent = (id: string, turns: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    let finished = 0
    const all = yield* client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
      Stream.runCollect,
    )
    return [...all].flatMap(({ event }) => (event._tag === "UserMessage" ? [event.text] : []))
  })

const eventsLetterOf = (session: Session) =>
  (session.letters ?? []).find((letter) => letter.from === "events")

describe("what a session hears while it is active", () => {
  it.live(
    "while its run is under way, the letter waits; once the run ended, it opens a turn of its own",
    () =>
      withApp(() =>
        Effect.gen(function* () {
          const client = yield* coreClient
          hold.until = yield* Deferred.make<void>()
          const { run, session } = yield* launch
          yield* happen("1")

          // Gathered, then posted: it waits for my next message while the run is under way.
          const waiting = yield* sessionWhen(session, (one) => eventsLetterOf(one) !== undefined)
          const letter = eventsLetterOf(waiting)
          assert.isFalse(letter?.alone)
          const read = parseEventLetter(letter?.text ?? "")
          assert.deepStrictEqual(
            read?.events.map((one) => [one.name, one.target, one.listen]),
            [[CONFLICTS, "thing#1", LISTEN.id]],
          )
          assert.include(letter?.text ?? "", "thing#1 now conflicts.")
          // Text someone wrote is fenced as data, never written in clear.
          assert.notInclude(letter?.text ?? "", "conflicts. Fix it now")
          assert.include(letter?.text ?? "", "Fix it now")
          assert.strictEqual(
            (yield* first(client.WatchRun({ id: run }))).status,
            "running",
            "the letter does not end the run",
          )

          // The run ends: the letter leaves alone, in a turn of its own.
          if (hold.until !== null) yield* Deferred.succeed(hold.until, undefined)
          const texts = yield* sent(session, 2)
          const [, second] = texts
          assert.isTrue(second?.startsWith('<daive-events version="1">'), second)
          const after = yield* sessionWhen(
            session,
            (one) => eventsLetterOf(one) === undefined && one.listenedTo !== undefined,
          )
          assert.strictEqual(after.wakesInARow, 1)
          assert.isFalse(after.readOutside)
        }),
      ),
  )

  it.live(
    "no letter for another target, for what Daive did, or for what the session itself did",
    () =>
      withApp(() =>
        Effect.gen(function* () {
          hold.until = null
          const { session } = yield* launch
          yield* happen("2")
          yield* happen("1", { byDaive: true })
          yield* happen("1", { session })
          yield* Effect.sleep("3 seconds")
          const now = yield* sessionWhen(session, () => true)
          assert.isUndefined(eventsLetterOf(now))
          assert.isUndefined(now.listenedTo)
        }),
      ),
  )

  it.live("under way, it goes with my next message, before my words", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        hold.until = yield* Deferred.make<void>()
        const { session } = yield* launch
        yield* happen("1")
        yield* sessionWhen(session, (one) => eventsLetterOf(one) !== undefined)
        yield* client.SendToSession({ id: session, text: "What happened?" })
        const texts = yield* sent(session, 2)
        const mine = texts[1] ?? ""
        assert.isTrue(mine.startsWith('<daive-events version="1">'), mine)
        assert.isTrue(mine.endsWith("\n\nWhat happened?"), mine)
        yield* sessionWhen(session, (one) => one.listenedTo !== undefined)
        if (hold.until !== null) yield* Deferred.succeed(hold.until, undefined)
      }),
    ),
  )

  it.live("a letter that carries text from outside marks the session before it leaves", () =>
    withApp(() =>
      Effect.gen(function* () {
        hold.until = null
        const { session } = yield* launch
        yield* happen("1", { trust: "outside" })
        const texts = yield* sent(session, 2)
        assert.isTrue(texts[1]?.startsWith('<daive-events version="1">'))
        const marked = yield* sessionWhen(session, (one) => one.readOutside)
        assert.isTrue(marked.readOutside)
      }),
    ),
  )
  it.live("a run blocked on my reply gets the letter with my answer, never alone", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        setup.blocked = true
        hold.until = yield* Deferred.make<void>()
        const { run, session } = yield* launch
        yield* runWhen(run, (one) => one.waits.some((wait) => wait._tag === "Reply"))
        yield* happen("1")
        yield* keptForNext(session)

        yield* client.SendToSession({ id: session, text: "Here is my answer." })
        const texts = yield* sent(session, 2)
        const mine = texts[1] ?? ""
        assert.isTrue(mine.startsWith('<daive-events version="1">'), mine)
        assert.isTrue(mine.endsWith("\n\nHere is my answer."), mine)
        yield* runWhen(run, (one) => !one.waits.some((wait) => wait._tag === "Reply"))
        if (hold.until !== null) yield* Deferred.succeed(hold.until, undefined)
      }),
    ),
  )

  it.live("a subagent called while the run is under way works in the foreground", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        setup.subagents = true
        setup.conversation = "probe-calls-fix"
        hold.until = yield* Deferred.make<void>()
        const { run, session } = yield* start
        const card = yield* waitingOn(session)
        assert.strictEqual(card?.subagent?.key, "fix")
        yield* client.AnswerPermission({
          id: session,
          requestId: card?.id ?? "",
          decision: new Allow(),
        })
        yield* conversationOf(client.WatchSession({ id: session }), 1)
        // Claude asked for the background; it ended before the turn did, so before the verdict.
        const held = yield* tasksWhen(
          client.WatchSessionTasks({ id: session }),
          (held) => taskLabelled(held, FIX_LABEL) !== undefined,
        )
        const task = taskLabelled(held, FIX_LABEL)
        assert.isFalse(task?.background)
        assert.strictEqual(task?.state, "done")
        assert.strictEqual((yield* runWhen(run, () => true)).status, "running")
        if (hold.until !== null) yield* Deferred.succeed(hold.until, undefined)
      }),
    ),
  )

  it.live("a letter waits for the end of a subagent of Daive at work, then leaves alone", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        setup.subagents = true
        setup.conversation = "probe-fix-works"
        hold.until = null
        const { run, session } = yield* start
        const card = yield* waitingOn(session)
        // Its run ended: the subagent goes to the background, as Claude asked.
        yield* runWhen(run, (one) => isEnded(one.status))
        yield* client.AnswerPermission({
          id: session,
          requestId: card?.id ?? "",
          decision: new Allow(),
        })
        yield* conversationOf(client.WatchSession({ id: session }), 1)
        yield* tasksWhen(client.WatchSessionTasks({ id: session }), (held) => {
          const task = taskLabelled(held, FIX_LABEL)
          return task?.background === true && task.state === "working"
        })
        yield* happen("1")
        yield* keptForNext(session)

        yield* hub.happen("fixed")
        const after = yield* sessionWhen(
          session,
          (one) => eventsLetterOf(one) === undefined && one.listenedTo !== undefined,
        )
        assert.strictEqual(after.wakesInARow, 1)
      }),
    ),
  )

  it.live("a session I stopped keeps its letter for my next message", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        hold.until = null
        setup.conversation = "probe-long"
        const { run, session } = yield* start
        yield* sessionWhen(session, (one) => one.status === "running" && one.live)
        yield* client.InterruptSession({ id: session })
        yield* sessionWhen(session, (one) => (one.stoppedAt ?? null) !== null)
        yield* runWhen(run, (one) => isEnded(one.status))
        yield* happen("1")
        yield* keptForNext(session)
      }),
    ),
  )

  it.live("a session whose turn failed keeps its letter for my next message", () =>
    withApp(() =>
      Effect.gen(function* () {
        hold.until = null
        setup.conversation = "probe-fails"
        const { run, session } = yield* start
        yield* sessionWhen(session, (one) => one.status === "failed")
        yield* runWhen(run, (one) => isEnded(one.status))
        yield* happen("1")
        yield* keptForNext(session)
      }),
    ),
  )

  it.live("a session asleep keeps its letter for my next message", () =>
    withApp(() =>
      Effect.gen(function* () {
        hold.until = null
        setup.conversation = "probe-sleeps"
        setup.canSleep = true
        const { run, session } = yield* start
        yield* sessionWhen(session, (one) => one.sleep?.state === "asleep")
        yield* runWhen(run, (one) => isEnded(one.status))
        yield* happen("1")
        yield* keptForNext(session)
      }),
    ),
  )

  it.live("the pause of the automations holds a letter that would leave alone", () =>
    withApp(() =>
      Effect.gen(function* () {
        const preferences = yield* Preferences
        hold.until = null
        const { run, session } = yield* launch
        yield* runWhen(run, (one) => isEnded(one.status))
        yield* preferences.set({ automations: { paused: true } })
        yield* happen("1")
        const posted = yield* sessionWhen(session, (one) => eventsLetterOf(one) !== undefined)
        assert.isTrue(eventsLetterOf(posted)?.alone)
        yield* Effect.sleep("2 seconds")
        assert.isUndefined((yield* sessionWhen(session, () => true)).listenedTo, "held")

        yield* preferences.set({ automations: { paused: false } })
        const texts = yield* sent(session, 2)
        assert.isTrue(texts[1]?.startsWith('<daive-events version="1">'), texts[1])
      }),
    ),
  )

  it.live("after 24 turns Daive opened alone in a row, the letter waits for my next message", () =>
    restarted(
      () =>
        Effect.gen(function* () {
          hold.until = null
          const { run, session } = yield* launch
          yield* runWhen(run, (one) => isEnded(one.status))
          return session
        }),
      (home, session) => editSession(home, session, { wakesInARow: 24 }),
      (session) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          assert.strictEqual((yield* sessionWhen(session, () => true)).wakesInARow, 24)
          yield* happen("1")
          yield* keptForNext(session)
          yield* client.SendToSession({ id: session, text: "Go on." })
          const after = yield* sessionWhen(session, (one) => one.listenedTo !== undefined)
          assert.strictEqual(after.wakesInARow, 0)
        }),
    ),
  )

  it.live("a session inactive for a day keeps its letter for my next message", () =>
    restarted(
      () =>
        Effect.gen(function* () {
          hold.until = null
          const { run, session } = yield* launch
          yield* runWhen(run, (one) => isEnded(one.status))
          return session
        }),
      (home, session) => editSession(home, session, { updatedAt: Date.now() - 25 * 3_600_000 }),
      (session) =>
        Effect.gen(function* () {
          yield* happen("1")
          yield* keptForNext(session)
        }),
    ),
  )

  it.live("a restart between its post and its leaving posts the letter again, once", () =>
    restarted(
      () =>
        Effect.gen(function* () {
          hold.until = yield* Deferred.make<void>()
          const { session } = yield* launch
          yield* happen("1")
          // Posted, waiting for my next message while the run is under way; Daive stops.
          yield* sessionWhen(session, (one) => eventsLetterOf(one) !== undefined)
          assert.isUndefined((yield* sessionWhen(session, () => true)).listenedTo)
          return session
        }),
      () => undefined,
      (session) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          // Read again from the journal, past the cursor that never moved.
          yield* sessionWhen(session, (one) => eventsLetterOf(one) !== undefined)
          yield* client.SendToSession({ id: session, text: "What happened?" })
          const texts = yield* client.WatchSession({ id: session }).pipe(
            Stream.takeUntil(
              ({ event }) => event._tag === "UserMessage" && event.text.endsWith("What happened?"),
            ),
            Stream.runCollect,
            Effect.map((all) =>
              [...all].flatMap(({ event }) => (event._tag === "UserMessage" ? [event.text] : [])),
            ),
          )
          assert.strictEqual(
            texts.filter((text) => text.includes("<daive-events")).length,
            1,
            texts.join("\n---\n"),
          )
          const after = yield* sessionWhen(session, (one) => one.listenedTo !== undefined)
          yield* Effect.sleep("3 seconds")
          const later = yield* sessionWhen(session, () => true)
          assert.isUndefined(eventsLetterOf(later), "not posted a second time")
          assert.deepStrictEqual(later.listenedTo, after.listenedTo)
        }),
    ),
  )
})
