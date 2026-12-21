import {
  type ActionDef,
  type CatalogSnapshot,
  type EventKind,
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
import { conversation, step } from "@daive/sdk/sandbox"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Deferred, Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { EventKinds, Events } from "../../../src/server/events/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { conversation as conversationOf, first } from "../../helpers.ts"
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
    const home = yield* homeWithRepo
    return yield* onApp(test).pipe(Effect.provide(TestApp({ home, conversations: [HEARS] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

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
      const session = yield* Effect.orDie(scope.openSession({ listens: [LISTEN] }))
      yield* Effect.orDie(session.send(`/conversation ${HEARS_NAME}`))
      const until = hold.until
      if (until !== null) yield* Deferred.await(until)
    }),
}

const registerProbe = (workspace: string) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    yield* catalog.registerActionKind("probe", listenerKind)
    yield* (yield* EventKinds).declare("probe", [CONFLICTS_KIND])
  })

/** Claude answers its first message, then each letter. */
const HEARS_NAME = "probe-hears"
const HEARS = conversation(HEARS_NAME, {
  turns: [[step.say("Working.")], [step.say("Heard it.")], [step.say("Again.")]],
})

const WATCH: Subject = { kind: "listener", name: "watch" }

/** Launches `watch` on the thing as the launch dialog does; its run, and the session it opened. */
const launch = Effect.gen(function* () {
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
  const id = opened.sessions[0] ?? ""
  // Its first answer is over: what it hears now comes after.
  yield* conversationOf(client.WatchSession({ id }), 1)
  return { run: run.id, session: id }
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
})
