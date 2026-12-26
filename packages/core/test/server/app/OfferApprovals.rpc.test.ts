import {
  type ActionDef,
  type CatalogSnapshot,
  CORE_SOURCE,
  Deny,
  type EventKind,
  literal,
  NO_CHOICES,
  offerSeenOf,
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
import { conversation as conversationOf, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories, and letters that gather for 2 s: slower than the default 5 s.
vi.setConfig({ testTimeout: 90_000 })

/**
 * My yes to an offer of a subscription starting alone, over WebSocket, the real app on a temporary
 * home, its Claude Code scripted. As the plugin `probe`, the test registers a kind of target
 * (things, in the workspace `api`), a kind of event about them, a kind of action `helper` that
 * works as a subagent (`fix`, `tidy`), and a kind `listener` whose run opens one session that
 * listens to the conflicts of its thing, offering `fix`.
 */
const withApp = <A, E, R>(test: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const home = yield* homeWithRepo
    return yield* onApp(test).pipe(
      Effect.provide(TestApp({ home, conversations: [LISTENS, CALLS] })),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const homeWithRepo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-offers-" }))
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
  data: { record: {} },
  entity: "probe.thing",
  version: 1,
}

const WATCH: Subject = { kind: "listener", name: "watch" }
const FIX: Subject = { kind: "helper", name: "fix" }

/** What the sessions of `watch` listen to: the conflicts of its thing, offering `fix`. */
const LISTEN: SessionListen = {
  id: `${CONFLICTS}>fix`,
  on: CONFLICTS,
  where: "",
  say: "{{ target }} now conflicts: offer to fix it.",
  offer: FIX,
}

/** What the test changes: what the next session listens to, and the run's hold. */
const probe = {
  listen: LISTEN,
  hold: null as Deferred.Deferred<void> | null,
  conversation: "probe-listens",
}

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

/** The kind `helper`: `fix` and `tidy` work as subagents on a thing. */
const helperKind: ActionKind = {
  kind: "helper",
  label: literal("Helper"),
  definitions: Stream.concat(Stream.make([definition("fix"), definition("tidy")]), Stream.never),
  subagent: {
    look: (def) => Effect.succeed({ label: `The ${def.name}`, description: `${def.name} it.` }),
    brief: (def) => Effect.succeed(`I am ${def.name}.`),
  },
  start: () => Effect.void,
}

/** The kind `listener`: its run opens one session that listens and has subagents. */
const listenerKind: ActionKind = {
  kind: "listener",
  label: literal("Listener"),
  definitions: Stream.concat(Stream.make([definition("watch")]), Stream.never),
  start: (scope) =>
    Effect.gen(function* () {
      const session = yield* Effect.orDie(
        scope.openSession({ listens: [probe.listen], subagents: true }),
      )
      yield* Effect.orDie(session.send(`/conversation ${probe.conversation}`))
      const until = probe.hold
      if (until !== null) yield* Deferred.await(until)
    }),
}

const registerProbe = (workspace: string) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    yield* catalog.registerActionKind("probe", helperKind)
    yield* catalog.registerActionKind("probe", listenerKind)
    yield* (yield* EventKinds).declare("probe", [CONFLICTS_KIND])
  })

/** Claude calls `fix` at each letter, and answers my message in between. */
const calls = (n: number) =>
  step.task({
    kind: "agent",
    agent: "fix",
    label: `Fix it ${n}`,
    prompt: "Fix the conflict.",
    steps: [step.say("Fixed.")],
    end: { state: "done", summary: "Fixed." },
  })
const LISTENS = conversation("probe-listens", {
  turns: [
    [step.say("Working.")],
    [calls(1), step.say("Back.")],
    [calls(2), step.say("Back again.")],
    [step.say("Noted.")],
    [calls(3), step.say("Back once more.")],
  ],
})
/** Claude only talks: a session whose letters the test reads before they leave. */
const CALLS = conversation("probe-talks", {
  turns: [[step.say("Working.")], [step.say("Heard it.")], [step.say("Again.")]],
})

/** Launches `watch` on the thing as the launch dialog does; the session it opened. */
const launch = Effect.gen(function* () {
  const client = yield* coreClient
  const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
    [WATCH, FIX].every((subject) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    ),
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
  yield* conversationOf(client.WatchSession({ id }), 1)
  return id
})

/** The thing conflicts, as its plugin records it. */
const happen = Effect.gen(function* () {
  yield* (yield* Events).dispatch({
    name: CONFLICTS,
    data: {},
    source: { owner: "probe" },
    trust: "own",
    entity: { kind: "probe.thing", id: "1" },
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

/** What the session `id` said up to the end of its `turns`-th turn. */
const linesUpTo = (id: string, turns: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    return yield* conversationOf(client.WatchSession({ id }), turns)
  })

/** The letter of the events the session `id` waits to send, once `when` accepts it. */
const letterWhen = (id: string, when: (text: string) => boolean) =>
  Effect.map(
    sessionWhen(id, (one) =>
      (one.letters ?? []).some((letter) => letter.from === "events" && when(letter.text)),
    ),
    (one) => (one.letters ?? []).find((letter) => letter.from === "events")?.text ?? "",
  )

/** My yes to the offer of `listen` starting alone, as `OfferAloneSwitch` sends it. */
const letAlone = (listen: SessionListen) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const [view] = yield* client.ListOfferStandings({ listener: WATCH, listens: [listen] })
    if (view?.sight == null) return yield* Effect.die("Nothing to allow.")
    yield* client.AllowOfferAlone({ listener: WATCH, listen, seen: offerSeenOf(view.sight) })
  })

const USE = `${LISTEN.id}@probe.thing:1`

describe("an offer that starts alone", () => {
  it.live(
    "a letter lets the agent it offers start once without a card; the next about the same target asks, until I write",
    () =>
      withApp(() =>
        Effect.gen(function* () {
          const client = yield* coreClient
          probe.listen = LISTEN
          probe.hold = null
          probe.conversation = "probe-listens"
          yield* letAlone(LISTEN)
          const session = yield* launch

          // The first conflict: the letter offers it alone, and Claude starts it without a card.
          yield* happen
          const second = yield* linesUpTo(session, 2)
          const letter = second.find((line) => line.startsWith("UserMessage: <daive-events")) ?? ""
          assert.deepStrictEqual(parseEventLetter(letter.slice("UserMessage: ".length))?.offers, [
            { key: "fix", label: "The fix", start: "alone" },
          ])
          assert.include(letter, "The person lets you run fix without asking for this event")
          assert.notInclude(second.join("\n"), "PermissionAsked")
          assert.include(second, "SessionNotice: core.sessions.subagentAlone")
          assert.include(second, "AssistantText: Back.")
          const used = yield* sessionWhen(session, (one) => (one.aloneUsed ?? []).length > 0)
          assert.deepStrictEqual(used.aloneUsed, [USE])

          // The next one on the same thing: it already ran alone since my last message, so a card.
          yield* happen
          const asked = yield* sessionWhen(session, (one) => one.pending.length > 0)
          const [request] = asked.pending
          assert.strictEqual(request?.subagent?.key, "fix")
          assert.isTrue(request?.subagent?.aloneUsed)
          assert.deepStrictEqual(
            [request?.subagent?.because?.name, request?.subagent?.because?.target],
            [CONFLICTS, "thing#1"],
          )
          yield* client.AnswerPermission({
            id: session,
            requestId: request?.id ?? "",
            decision: new Deny({ reason: "" }),
          })
          yield* linesUpTo(session, 3)

          // I write: it may start alone again.
          yield* client.SendToSession({ id: session, text: "Go on." })
          const cleared = yield* sessionWhen(
            session,
            (one) => (one.aloneUsed ?? []).length === 0 && one.status !== "running",
          )
          assert.deepStrictEqual(cleared.aloneUsed, [])
          yield* linesUpTo(session, 4)
          yield* happen
          const fifth = yield* linesUpTo(session, 5)
          assert.include(fifth, "AssistantText: Back once more.")
          assert.strictEqual(
            fifth.filter((line) => line === "PermissionAsked").length,
            1,
            "only the card of the second letter",
          )
        }),
      ),
  )

  it.live(
    "my yes holds only for what I saw: a stale sight is refused, and a change makes it ask again",
    () =>
      withApp(() =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const standing = (listen: SessionListen) =>
            Effect.map(
              client.ListOfferStandings({ listener: WATCH, listens: [listen] }),
              ([view]) => view?.standing,
            )
          // Nothing in a file says alone: it asks until I say so.
          assert.strictEqual(yield* standing(LISTEN), "ask")
          const refused = yield* Effect.flip(
            client.AllowOfferAlone({ listener: WATCH, listen: LISTEN, seen: "not what it is" }),
          )
          assert.strictEqual(keyOf(refused), "core.sessions.offerChanged")
          assert.strictEqual(yield* standing(LISTEN), "ask")

          yield* letAlone(LISTEN)
          assert.strictEqual(yield* standing(LISTEN), "alone")
          // Its text, its filter or the agent it offers changed: what I saw no longer holds.
          assert.strictEqual(yield* standing({ ...LISTEN, say: "Rebase it." }), "changed")
          assert.strictEqual(yield* standing({ ...LISTEN, where: "anything" }), "changed")
          assert.strictEqual(
            yield* standing({ ...LISTEN, offer: { kind: "helper", name: "tidy" } }),
            "changed",
          )

          // A session that listens with a changed text: its letter offers it on a card.
          probe.listen = { ...LISTEN, say: "{{ target }} conflicts again." }
          probe.hold = yield* Deferred.make<void>()
          probe.conversation = "probe-talks"
          const changed = yield* launch
          yield* happen
          const asks = yield* letterWhen(changed, (text) => text.includes("<offer"))
          assert.deepStrictEqual(parseEventLetter(asks)?.offers, [
            { key: "fix", label: "The fix", start: "ask" },
          ])
          yield* Deferred.succeed(probe.hold, undefined)
        }),
      ),
  )

  it.live("taking my yes back holds at once, even for a session already open", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        probe.listen = LISTEN
        probe.hold = yield* Deferred.make<void>()
        probe.conversation = "probe-talks"
        yield* letAlone(LISTEN)
        // Its run is under way: the letter waits, and says how its offer starts.
        const session = yield* launch
        yield* happen
        yield* letterWhen(session, (text) => text.includes('start="alone"'))
        // Where every yes of mine is: Settings › Permissions, which takes it back as its editor does.
        const groups = yield* first(client.WatchPermissions(), (all) =>
          all.some((one) => one.book === "offers" && one.holders.length > 0),
        )
        const holder = groups.find((one) => one.book === "offers")?.holders[0]
        assert.deepStrictEqual(
          [holder?.id, holder?.permissions.map((one) => [one.id, one.value])],
          [subjectKey(WATCH), [[LISTEN.id, "auto"]]],
        )
        yield* client.SetPermissions({
          owner: CORE_SOURCE,
          book: "offers",
          holder: holder?.id ?? "",
          digest: holder?.digest ?? "",
          values: { [LISTEN.id]: "ask" },
        })
        const now = yield* letterWhen(session, (text) => text.includes('start="ask"'))
        assert.notInclude(now, "without asking for this event")
        assert.strictEqual(
          (yield* client.ListOfferStandings({ listener: WATCH, listens: [LISTEN] }))[0]?.standing,
          "ask",
        )
        yield* Deferred.succeed(probe.hold, undefined)
      }),
    ),
  )
})
