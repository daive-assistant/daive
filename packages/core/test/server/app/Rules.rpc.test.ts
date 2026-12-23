import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  type AutomationsView,
  admit,
  type CatalogSnapshot,
  CORE_RPC_PATH,
  DEFAULT_AUTOMATIONS,
  DEFAULT_LATE,
  DEFAULT_RULE_MODE,
  type EntityRef,
  type EventScope,
  type Firing,
  type HoldReason,
  literal,
  NO_CHOICES,
  type Notification,
  type PermissionMode,
  plan,
  type QueueView,
  QuotaWindow,
  type RuleSpec,
  type Run,
  type Session,
  type Subject,
  seenOf,
  subjectKey,
  type TargetLookup,
  TriggerRpcs,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { type ActionKind, type OperationSpec, RunFailed, type TargetKind } from "@daive/sdk/server"
import { NodeServices, NodeSocket } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Layer, Stream, SubscriptionRef } from "effect"
import { HttpServer } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { dueEventOf } from "../../../src/server/app/index.ts"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Alarms } from "../../../src/server/clock/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { sessionNoticeKey } from "../../../src/server/notifications/index.ts"
import { Launcher, ruleRunIdOf, runNoticeKey } from "../../../src/server/runs/index.ts"
import {
  AUTOMATION_CHANGED_KIND,
  changedNoticeKey,
  FIRINGS_FILE_NAME,
  RULES_FILE_NAME,
  Rules,
} from "../../../src/server/triggers/index.ts"
import { accessHeaders, coreClient, Scripted, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf, movableClock, TALLY } from "../../helpers.ts"
import { fire } from "../runs/runsKit.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/**
 * The automations over WebSocket, the real app on an ephemeral port, its Claude Code scripted.
 * The core serves `TriggerRpcs` within `CoreRpcs`; this client speaks that group alone on the
 * same socket path, as the Automations page does.
 */
const triggersClient = Effect.gen(function* () {
  const address = yield* HttpServer.addressFormattedWith((it) => Effect.succeed(it))
  const access = yield* accessHeaders
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
          headers: { origin: address, ...access },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    ),
  )
  return yield* RpcClient.make(TriggerRpcs).pipe(Effect.provide(protocol))
})

/** A thing of the test plugin `probe`, in the workspace the test added. */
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

const thing = (id: string): EntityRef => ({ kind: "probe.thing", id })
const THING = thing("1")

const definition = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "probe.thing" }],
  effects: name === "post" ? "external" : "read",
  issues: [],
})

/** A write of `probe` on a thing, a function: asked of me, whoever launched the run. */
const postFunction: OperationSpec<{ readonly id: string }> = {
  id: "post",
  kind: "thing",
  label: literal("Post"),
  description: "Posts on a thing.",
  inputs: [],
  outputs: [],
  effect: "write",
  trust: "own",
  run: () => Effect.succeed({}),
}

/**
 * The kind `probe`: `open` opens one session asking for the mode that does the most without me;
 * `quick` ends at once; `hold` runs until stopped; `post` writes on its thing.
 */
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  definitions: Stream.concat(
    Stream.make(["open", "quick", "hold", "post"].map(definition)),
    Stream.never,
  ),
  start: (scope) => {
    switch (scope.run.subject.name) {
      case "open":
        return Effect.asVoid(Effect.orDie(scope.openSession({ permissionMode: "auto" })))
      case "hold":
        return Effect.never
      case "post":
        return Effect.ignore(scope.call({ function: "probe.post", inputs: {} }))
      default:
        return Effect.void
    }
  },
}

const registerProbe = (workspace: string) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    yield* catalog.registerActionKind("probe", probeKind)
    yield* catalog.registerFunction("probe", postFunction)
  })

/** A fresh `<root>/home`, with the repository `api` in the person's home folder. */
const withApp = <A, E, R>(test: (home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "daive-rules-rpc-" }),
    )
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* test(`${root}/home`)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/**
 * The app on `home`, with the workspace `api` (added when it is not there yet) and `probe`; on the
 * clock `time` when the test moves it.
 */
const onApp = <A, E, R>(
  home: string,
  test: (workspace: string) => Effect.Effect<A, E, R>,
  plugins: ReadonlyArray<string> = [],
  time = movableClock(),
) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const listed = yield* first(client.WatchWorkspaces())
    const id = listed[0]?.id ?? (yield* client.AddWorkspace({ path: "~/api" })).id
    yield* registerProbe(id)
    return yield* test(id)
  }).pipe(
    Effect.provide(TestApp({ home, plugins }).pipe(Layer.provideMerge(time.layer))),
    Effect.scoped,
  )

/** A rule of mine (owner `core`) that launches `name` of `probe` on `custom.ping`. */
const rule = (name: string, patch: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "r-1",
  name: "Ping",
  enabled: true,
  on: ["custom.ping"],
  where: {},
  subject: { kind: "probe", name },
  inputs: {},
  ...patch,
})

/**
 * Saves `spec`, then lets it start alone on what the page shows of it, as I do: its sight once its
 * action is known, sent back as what I saw.
 */
const saveAlone = (spec: RuleSpec) =>
  Effect.gen(function* () {
    const client = yield* triggersClient
    yield* client.SaveRule({ rule: spec, alone: null })
    const view = yield* first(client.WatchAutomations(), (it: AutomationsView) =>
      it.rules.some((one) => one.id === spec.id && one.sight !== null),
    )
    const sight = view.rules.find((one) => one.id === spec.id)?.sight
    if (sight == null) return yield* Effect.die(new Error("no sight"))
    yield* client.AllowAlone({ owner: "core", rule: spec.id, seen: seenOf(sight) })
  })

/** Records `custom.ping` about `entity` (none: `null`), with `scope`; its id. */
const ping = (entity: EntityRef | null = THING, scope?: EventScope) =>
  Effect.flatMap(Events, (events) =>
    events.dispatch({
      name: "custom.ping",
      data: {},
      source: { owner: "probe" },
      trust: "own",
      ...(entity === null ? {} : { entity }),
      ...(scope === undefined ? {} : { scope }),
    }),
  ).pipe(Effect.map((dispatched) => dispatched.event.id))

/** Whether the queue holds the run `id` now, as the page reads it. */
const heldNow = (id: string) =>
  Effect.gen(function* () {
    const view = yield* first((yield* coreClient).WatchQueue())
    return admit(view.state, Date.now()).held.has(id)
  })

/** What came of `event` for my rule `id`, once it settled. */
const firingOf = (event: string, id = "r-1") =>
  Effect.gen(function* () {
    const client = yield* triggersClient
    const firings = client.WatchAutomations().pipe(Stream.map((view) => view.firings))
    return yield* fire(firings, event, id, "core", heldNow)
  })

/** The run `id` once `when` holds of it. */
const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchRun({ id }), when))

const running = (run: Run) => run.status === "running"

/** The mode of the session the run `run` opened. */
const modeOf = (run: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const opened = yield* runWhen(run, (it) => it.sessions.length > 0)
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === opened.sessions[0]),
    )
    return all.find((one) => one.id === opened.sessions[0])?.permissionMode as PermissionMode
  })

/** The core's notice about the run `id` once `when` holds of it. */
const noticeOf = (id: string, when: (notice: Notification) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const key = runNoticeKey(id)
    const all = yield* first(client.WatchNotifications(), (all: ReadonlyArray<Notification>) =>
      all.some((one) => one.key === key && when(one)),
    )
    return all.find((one) => one.key === key && when(one)) as Notification
  })

/** The kind `talk`, whose action `chat` on a thing opens Claude, then works until stopped. */
const registerTalk = Effect.flatMap(Catalog, (catalog) =>
  catalog.registerActionKind("probe", {
    kind: "talk",
    label: literal("Talk"),
    alwaysOpensSession: true,
    definitions: Stream.concat(Stream.make([definition("chat")]), Stream.never),
    start: (scope) =>
      Effect.andThen(Effect.orDie(scope.openSession({ permissionMode: "default" })), Effect.never),
  }),
)

/** My launch of `talk:chat` on the thing `id`, planned as the dialog plans it; its run. */
const launchChat = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject: Subject = { kind: "talk", name: "chat" }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [thing(id)] })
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

/** Why the queue holds the run `id`, as the page works it out, once `when` holds of it. */
const heldOn = (id: string, when: (reasons: ReadonlyArray<HoldReason>) => boolean) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchQueue(), (view: QueueView) =>
      when(admit(view.state, Date.now()).held.get(id) ?? []),
    ).pipe(Effect.map((view) => admit(view.state, Date.now()).held.get(id) ?? [])),
  )

const setGuardrails = (patch: Partial<typeof DEFAULT_AUTOMATIONS>) =>
  Effect.flatMap(coreClient, (client) =>
    client.SetPreferences({ patch: { automations: { ...DEFAULT_AUTOMATIONS, ...patch } } }),
  )

describe("automations over WebSocket", () => {
  it.live("a new automation asks first: its run waits, tells me, and runs on my go-ahead", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          const client = yield* triggersClient
          assert.strictEqual(DEFAULT_RULE_MODE, "ask")
          const saved = yield* client.SaveRule({ rule: rule("open"), alone: null })
          assert.deepStrictEqual([saved.owner, saved.allowed], ["core", null])

          const event = yield* ping()
          const waits = yield* firingOf(event)
          const run = ruleRunIdOf("core/r-1", event)
          assert.deepStrictEqual([waits.outcome, waits.run], ["held", run])
          // Its run waits for my go-ahead in the queue, and tells me as any run that waits.
          const told = yield* noticeOf(run, (one) => one.readAt === null)
          assert.deepStrictEqual(
            [told.source, told.kind, told.href],
            ["core", "run.waiting", `/runs/${run}`],
          )

          // My go-ahead: started as released by me, mine, its session in the kind's own mode.
          const core = yield* coreClient
          const queued = yield* runWhen(run, () => true)
          const approved = yield* core.ApproveRuns({
            runs: [{ id: run, seen: queued.request.seen }],
          })
          assert.deepStrictEqual(approved.changed, [])
          const ran = yield* runWhen(run, (it) => it.sessions.length > 0)
          assert.deepStrictEqual(ran.launchedBy, {
            _tag: "Rule",
            rule: "core/r-1",
            event,
            depth: 1,
            released: true,
            name: "Ping",
          })
          assert.deepStrictEqual([ran.grant.behind, ran.grant.gesture], ["me", true])
          assert.strictEqual(yield* modeOf(run), "auto")
          const launched = yield* firingOf(event)
          assert.deepStrictEqual([launched.outcome, launched.run], ["started", run])
          // Nothing waits for me any more: what told me is read, or told what came after.
          const after = yield* noticeOf(
            run,
            (one) => one.kind !== "run.waiting" || one.readAt !== null,
          )
          assert.isTrue(after.kind !== "run.waiting" || after.readAt !== null)
          // Twice: it no longer waits for my go-ahead, and comes back as changed.
          const again = yield* core.ApproveRuns({ runs: [{ id: run, seen: queued.request.seen }] })
          assert.deepStrictEqual(again.changed, [run])
        }),
      ),
    ),
  )

  it.live(
    "alone, it launches with the rule behind it, its sessions in my default mode at most",
    () =>
      withApp((home) =>
        onApp(home, () =>
          Effect.gen(function* () {
            yield* saveAlone(rule("open"))
            const event = yield* ping()
            const fired = yield* firingOf(event)
            assert.strictEqual(fired.outcome, "started")
            const run = yield* runWhen(fired.run ?? "", (it) => it.sessions.length > 0)
            assert.deepStrictEqual(run.launchedBy, {
              _tag: "Rule",
              rule: "core/r-1",
              event,
              depth: 1,
              name: "Ping",
            })
            // The rule behind it, my default mode at most, no gesture of mine.
            assert.deepStrictEqual(
              [run.grant.behind, run.grant.maxMode, run.grant.gesture],
              ["rule", "default", false],
            )
            assert.strictEqual(yield* modeOf(run.id), "default")
          }),
        ),
      ),
  )

  it.live("fires nothing on what Daive made happen, nor on what happened before the rule", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          const client = yield* triggersClient
          const before = yield* ping()
          yield* client.SaveRule({ rule: rule("quick"), alone: null })
          const own = yield* ping(THING, { byDaive: true })
          const after = yield* ping()
          // Read in order: once the last one fired, the others were read.
          yield* firingOf(after)
          const view = yield* first(client.WatchAutomations())
          assert.deepStrictEqual(
            view.firings.map((one) => one.event.id),
            [after],
          )
          assert.notInclude([before, own], view.firings[0]?.event.id)
        }),
      ),
    ),
  )

  it.live("holds to the guardrails: the pause, the cap of the day, of a run, the depth", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          yield* saveAlone(rule("quick"))
          const ended = (run: Run) => run.status === "succeeded"

          // Paused: its run waits in the queue, then starts once the pause is over.
          yield* setGuardrails({ paused: true })
          const paused = yield* firingOf(yield* ping())
          assert.deepStrictEqual(
            [paused.outcome, paused.mode, paused.note],
            ["held", "alone", null],
          )

          // The paused one started alone today too: the second is the last of the day.
          yield* setGuardrails({ perRuleDay: 2 })
          yield* runWhen(paused.run ?? "", ended)
          const once = yield* firingOf(yield* ping())
          assert.strictEqual(once.outcome, "started")
          yield* runWhen(once.run ?? "", ended)
          const twice = yield* firingOf(yield* ping())
          assert.deepStrictEqual(
            [twice.outcome, twice.mode, keyOf(twice.note)],
            ["held", "ask", "core.triggers.note.capReached"],
          )

          // On another thing: the run that waits for me on the first skips what fires there.
          yield* setGuardrails({ perRun: 1 })
          const tree = { run: "r-x", root: "r-x" }
          const inRun = yield* firingOf(yield* ping(thing("2"), tree))
          assert.strictEqual(inRun.outcome, "started")
          yield* runWhen(inRun.run ?? "", ended)
          const againInRun = yield* firingOf(yield* ping(thing("2"), tree))
          assert.deepStrictEqual(
            [againInRun.outcome, keyOf(againInRun.note)],
            ["skipped", "core.triggers.note.perRun"],
          )

          yield* setGuardrails({ depth: 3 })
          const deep = yield* firingOf(yield* ping(THING, { depth: 3 }))
          assert.deepStrictEqual(
            [deep.outcome, deep.depth, keyOf(deep.note)],
            ["skipped", 4, "core.triggers.note.depth"],
          )
        }),
      ),
    ),
  )

  it.live("never twice on the same target, and few places for what starts alone", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          yield* saveAlone(rule("hold"))
          const held = yield* firingOf(yield* ping())
          assert.strictEqual(held.outcome, "started")
          yield* runWhen(held.run ?? "", running)
          const busy = yield* firingOf(yield* ping())
          assert.deepStrictEqual(
            [busy.outcome, busy.run, keyOf(busy.note)],
            ["skipped", held.run, "core.triggers.note.busy"],
          )

          // Its places taken, the next waits in the queue, alone, until one is free.
          yield* setGuardrails({ atOnce: 1 })
          const crowded = yield* firingOf(yield* ping(thing("2")))
          assert.deepStrictEqual(
            [crowded.outcome, crowded.mode, crowded.note],
            ["held", "alone", null],
          )
          yield* setGuardrails({ atOnce: 2 })
          yield* runWhen(crowded.run ?? "", running)
        }),
      ),
    ),
  )

  it.live("a plan that needs me is skipped; a write from a rule's run waits for my yes", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          yield* saveAlone(rule("post"))
          // About no thing, and no workspace of its own: nothing to plan it on.
          const nowhere = yield* firingOf(yield* ping(null))
          assert.deepStrictEqual([nowhere.outcome, nowhere.run], ["skipped", null])
          assert.isNotNull(nowhere.note)

          const fired = yield* firingOf(yield* ping())
          assert.strictEqual(fired.outcome, "started")
          const asking = yield* runWhen(fired.run ?? "", (it) =>
            it.waits.some((wait) => wait._tag === "Confirm"),
          )
          assert.deepStrictEqual([asking.status, asking.waitingForMe], ["waiting", true])
        }),
      ),
    ),
  )

  it.live("my rules: what one left in the queue is cancelled with it deleted", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          const client = yield* triggersClient
          yield* client.SaveRule({ rule: rule("quick"), alone: null })
          const left = yield* firingOf(yield* ping())
          assert.strictEqual(left.outcome, "held")
          yield* client.DeleteRule({ id: "r-1" })
          const gone = yield* runWhen(left.run ?? "", (run) => run.status === "cancelled")
          assert.strictEqual(keyOf(gone.error), "core.triggers.note.ruleDeleted")
          const view = yield* first(client.WatchAutomations())
          assert.deepStrictEqual(view.rules, [])
        }),
      ),
    ),
  )

  it.live(
    "fires once per event across a restart, and a cut launch is launched again, once",
    () =>
      withApp((home) =>
        Effect.gen(function* () {
          const firstRun = yield* onApp(home, () =>
            Effect.gen(function* () {
              // An event before the rule: it fires nothing, but a cut launch is kept for it below.
              const early = yield* ping(thing("2"))
              yield* saveAlone(rule("quick"))
              const event = yield* ping()
              const fired = yield* firingOf(event)
              yield* runWhen(fired.run ?? "", (run) => run.status === "succeeded")
              return { early, event, fired }
            }),
          )

          // Read again from the start, and a launch a stop cut, as the files hold them.
          const rulesPath = join(home, RULES_FILE_NAME)
          const held = JSON.parse(readFileSync(rulesPath, "utf8"))
          writeFileSync(rulesPath, JSON.stringify({ ...held, readUpTo: { at: 0, id: "" } }))
          const firingsPath = join(home, FIRINGS_FILE_NAME)
          const kept = JSON.parse(readFileSync(firingsPath, "utf8"))
          const stored = kept.firings.find((one: Firing) => one.id === firstRun.fired.id)
          const cut = {
            ...stored,
            id: `core/r-1@${firstRun.early}`,
            event: { ...stored.event, id: firstRun.early },
            target: thing("2"),
            status: "launching",
            run: null,
          }
          // The first launch made its run, but the stop came before it was settled.
          const launching = kept.firings.map((one: Firing) =>
            one.id === firstRun.fired.id ? { ...one, status: "launching", run: null } : one,
          )
          writeFileSync(firingsPath, JSON.stringify({ ...kept, firings: [cut, ...launching] }))

          yield* onApp(home, () =>
            Effect.gen(function* () {
              // Its run was not made: launched now, alone as it was going to.
              const recovered = yield* firingOf(firstRun.early)
              assert.deepStrictEqual(
                [recovered.mode, recovered.run],
                ["alone", ruleRunIdOf("core/r-1", firstRun.early)],
              )
              // Its run was made: launched, never offered to run a second time.
              const made = yield* firingOf(firstRun.event)
              assert.deepStrictEqual([made.outcome, made.run], ["started", firstRun.fired.run])
              const next = yield* ping()
              yield* firingOf(next)
              const view = yield* first((yield* triggersClient).WatchAutomations())
              assert.strictEqual(
                view.firings.filter((one) => one.event.id === firstRun.event).length,
                1,
              )
            }),
          )
        }),
      ),
    // Two Daives start one after the other.
    90_000,
  )

  it.live("leaves Claude to me above the share: at 84 % a rule waits, my launch goes", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          yield* registerTalk
          const scripted = yield* Scripted
          const resetsAt = Date.now() + 3_600_000
          scripted.quotaWindows = [
            new QuotaWindow({ kind: "session", model: null, utilization: 84, resetsAt }),
          ]
          yield* saveAlone({ ...rule("chat"), subject: { kind: "talk", name: "chat" } })
          // Launched, its run held in the queue.
          const fired = yield* firingOf(yield* ping())
          assert.strictEqual(fired.outcome, "held")
          const held = fired.run ?? ""
          assert.deepStrictEqual(yield* heldOn(held, (it) => it.length > 0), [
            { _tag: "Quota", resetsAt, yielding: { window: "session", utilization: 84 } },
          ])
          // Mine goes, the rule's still waits.
          yield* runWhen(yield* launchChat("2"), running)
          assert.strictEqual((yield* runWhen(held, () => true)).status, "queued")
        }),
      ),
    ),
  )

  it.live("starts both, a rule's and mine, when the quota cannot be read", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          yield* registerTalk
          ;(yield* Scripted).quotaUnreadable = true
          yield* saveAlone({ ...rule("chat"), subject: { kind: "talk", name: "chat" } })
          const fired = yield* firingOf(yield* ping())
          assert.strictEqual(fired.outcome, "started")
          yield* runWhen(fired.run ?? "", running)
          yield* runWhen(yield* launchChat("2"), running)
        }),
      ),
    ),
  )

  it.live(
    "what an older Daive left waiting for my go-ahead comes back as a run that waits for it",
    () =>
      withApp((home) =>
        Effect.gen(function* () {
          // Its event is kept; the rule, saved after it, fired nothing on it.
          const event = yield* onApp(home, () =>
            Effect.gen(function* () {
              const early = yield* ping()
              yield* (yield* triggersClient).SaveRule({ rule: rule("quick"), alone: null })
              return early
            }),
          )
          // As a Daive of `firings.json` v2 kept it: a firing that waits for my go-ahead.
          const at = Date.now()
          writeFileSync(
            join(home, FIRINGS_FILE_NAME),
            JSON.stringify({
              version: 2,
              firings: [
                {
                  id: `core/r-1@${event}`,
                  owner: "core",
                  rule: "r-1",
                  ruleName: "Ping",
                  event: { id: event, name: "custom.ping", at },
                  target: THING,
                  root: null,
                  depth: 1,
                  subject: { kind: "probe", name: "quick" },
                  mode: "ask",
                  status: "queued",
                  run: null,
                  note: null,
                  at,
                  settledAt: at,
                },
              ],
            }),
          )

          yield* onApp(home, () =>
            Effect.gen(function* () {
              const back = yield* firingOf(event)
              const run = ruleRunIdOf("core/r-1", event)
              assert.deepStrictEqual([back.outcome, back.run], ["held", run])
              const waits = yield* runWhen(run, () => true)
              assert.deepStrictEqual(
                [waits.status, waits.hold?.approval, keyOf(waits.hold?.note ?? null)],
                ["queued", true, "core.triggers.note.asks"],
              )
            }),
          )
          const kept = JSON.parse(readFileSync(join(home, FIRINGS_FILE_NAME), "utf8"))
          assert.deepStrictEqual([kept.version, kept.setAside], [3, []])
        }),
      ),
    // Two Daives start one after the other.
    90_000,
  )

  it.live(
    "a rule changed since my yes asks again, tells me at once, and starts alone once undone",
    () =>
      withApp((home) =>
        onApp(home, () =>
          Effect.gen(function* () {
            const client = yield* coreClient
            // The action `edited` of a kind whose definition a teammate changes (its digest).
            const edited = { ...definition("edited"), digest: "v1" }
            const definitions = yield* SubscriptionRef.make<ReadonlyArray<ActionDef>>([edited])
            yield* (yield* Catalog).registerActionKind("probe", {
              kind: "beta",
              label: literal("Beta"),
              definitions: SubscriptionRef.changes(definitions),
              start: () => Effect.void,
            })
            const spec: RuleSpec = { ...rule("edited"), subject: { kind: "beta", name: "edited" } }
            yield* saveAlone(spec)
            const started = yield* firingOf(yield* ping())
            assert.strictEqual(started.outcome, "started")

            const key = changedNoticeKey("core/r-1")
            const changedNotice = (when: (notice: Notification) => boolean) =>
              Effect.map(
                first(client.WatchNotifications(), (all: ReadonlyArray<Notification>) =>
                  all.some((one) => one.key === key && when(one)),
                ),
                (all) => all.find((one) => one.key === key && when(one)) as Notification,
              )

            yield* SubscriptionRef.set(definitions, [{ ...edited, digest: "v2" }])
            const told = yield* changedNotice((one) => one.readAt === null)
            assert.deepStrictEqual(
              [told.source, told.kind, told.href, keyOf(told.title)],
              [
                "core",
                AUTOMATION_CHANGED_KIND,
                "/automations?rule=core%2Fr-1",
                "core.notifications.notice.changed.title",
              ],
            )
            const triggers = yield* triggersClient
            const view = yield* first(triggers.WatchAutomations(), (it: AutomationsView) =>
              it.rules.some((one) => one.standing === "changed"),
            )
            // My yes is kept, with what I saw: undoing the change gives it back.
            assert.isNotNull(view.rules[0]?.allowed?.saw)
            const waits = yield* firingOf(yield* ping(thing("2")))
            assert.deepStrictEqual(
              [waits.outcome, waits.mode, keyOf(waits.note)],
              ["held", "ask", "core.triggers.note.changed"],
            )

            // Undone: my yes holds again, and what told me is read.
            yield* SubscriptionRef.set(definitions, [edited])
            const read = yield* changedNotice((one) => one.readAt !== null)
            assert.isNotNull(read.readAt)
            const again = yield* firingOf(yield* ping(thing("3")))
            assert.strictEqual(again.outcome, "started")
          }),
        ),
      ),
  )
})

describe("the checks of a rule's run", () => {
  it.live(
    "run as my yes to the rule saw them, ask after text of others, ask when they changed",
    () =>
      withApp((home) =>
        onApp(home, (workspace) =>
          Effect.gen(function* () {
            const client = yield* coreClient
            // The action `fix` of a kind whose file a teammate changes: its checks, its digest.
            const fix = (run: string): ActionDef => ({
              ...definition("fix"),
              checks: { commands: [{ name: "test", run }] },
            })
            const definitions = yield* SubscriptionRef.make<ReadonlyArray<ActionDef>>([fix("true")])
            yield* (yield* Catalog).registerActionKind("probe", {
              kind: "checker",
              label: literal("Checker"),
              definitions: SubscriptionRef.changes(definitions),
              start: () => Effect.void,
            })
            const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"
            const confirmOf = (run: Run) => run.waits.find((wait) => wait._tag === "Confirm")
            const approvedHere = () =>
              Object.keys(
                JSON.parse(readFileSync(join(home, "check-approvals.json"), "utf8")).workspaces[
                  workspace
                ] ?? {},
              ).toSorted()
            yield* saveAlone({ ...rule("fix"), subject: { kind: "checker", name: "fix" } })

            // My yes to the rule saw its checks: they run alone, approved for the workspace.
            const fired = yield* firingOf(yield* ping())
            assert.strictEqual(fired.outcome, "started")
            const passed = yield* runWhen(fired.run ?? "", ended)
            assert.deepStrictEqual(
              [passed.status, passed.grant.behind, passed.checked?.state],
              ["succeeded", "rule", "passed"],
            )
            assert.deepStrictEqual(approvedHere(), ["true"])

            // After text written by others: a card, approved or not, its session no `auto`.
            const outsideEvent = yield* Effect.flatMap(Events, (events) =>
              events.dispatch({
                name: "custom.ping",
                data: {},
                source: { owner: "probe" },
                trust: "outside",
                entity: thing("2"),
              }),
            )
            const outside = yield* firingOf(outsideEvent.event.id)
            assert.strictEqual(outside.outcome, "started")
            const asking = yield* runWhen(outside.run ?? "", (run) => confirmOf(run) !== undefined)
            const card = confirmOf(asking)
            assert.deepStrictEqual(
              [asking.readOutside, card?._tag === "Confirm" && keyOf(card.preview.label)],
              [true, "core.checks.card.outside"],
            )
            yield* client.AnswerWait({
              run: asking.id,
              wait: card?.id ?? "",
              answer: { _tag: "Confirm", allow: false },
            })
            const skipped = yield* runWhen(asking.id, ended)
            assert.deepStrictEqual(
              [skipped.status, skipped.checked?.state, keyOf(skipped.checked?.why ?? null)],
              ["succeeded", "skipped", "core.checks.why.byMe"],
            )

            // A command changed in its file: the rule asks me again before anything runs.
            yield* SubscriptionRef.set(definitions, [fix("test -d .")])
            const held = yield* firingOf(yield* ping(thing("3")))
            assert.deepStrictEqual([held.outcome, held.mode], ["held", "ask"])
            assert.deepStrictEqual(approvedHere(), ["true"])

            // A plugin alone with the changed command, never approved here: its card asks me.
            const byTrigger = yield* (yield* Launcher).launchByTrigger("probe", {
              trigger: "test",
              subject: { kind: "checker", name: "fix" },
              targets: [thing("4")],
            })
            const unapproved = yield* runWhen(byTrigger.id, (run) => confirmOf(run) !== undefined)
            const asked = confirmOf(unapproved)
            assert.strictEqual(
              asked?._tag === "Confirm" && keyOf(asked.preview.label),
              "core.checks.card.unapproved",
            )
            yield* client.AnswerWait({
              run: byTrigger.id,
              wait: asked?.id ?? "",
              answer: { _tag: "Confirm", allow: true },
            })
            const checked = yield* runWhen(byTrigger.id, ended)
            assert.deepStrictEqual(
              [checked.status, checked.checked?.state],
              ["succeeded", "passed"],
            )
            assert.deepStrictEqual(approvedHere(), ["test -d .", "true"])
          }),
        ),
      ),
  )
})

/** The kind `clocky`, whose action `daily` runs in a workspace and ends at once. */
const registerClocky = Effect.flatMap(Catalog, (catalog) =>
  catalog.registerActionKind("probe", {
    kind: "clocky",
    label: literal("Clocky"),
    definitions: Stream.concat(
      Stream.make([{ ...definition("daily"), bindings: [{ kind: WORKSPACE_KIND }] }]),
      Stream.never,
    ),
    start: () => Effect.void,
  }),
)

/** A rule of mine that launches `clocky:daily` every day at 09:00 in `workspace`. */
const dailyRule = (id: string, workspace: string): RuleSpec => ({
  id,
  name: id,
  enabled: true,
  on: [],
  where: {},
  subject: { kind: "clocky", name: "daily" },
  inputs: {},
  workspace,
  schedule: {
    when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], at: ["09:00"] },
    late: DEFAULT_LATE,
  },
})

const NINE = Date.parse("2026-12-18T09:00:00Z")
const DAY = 86_400_000

/** A due time of the rule `id` of mine, as its alarm rings it; the event's id. */
const dueOf = (id: string, dueAt: number, lateMinutes = 0) =>
  Effect.flatMap(Events, (events) =>
    events.dispatch(
      dueEventOf({
        alarm: `rule/core/${id}`,
        dueAt,
        lateMs: lateMinutes * 60_000,
        missed: lateMinutes === 0 ? 0 : 1,
        why: lateMinutes === 0 ? "onTime" : "off",
        run: true,
      }),
    ),
  ).pipe(Effect.map((dispatched) => dispatched.event.id))

describe("the firings of one rule", () => {
  it.live("are watched by the rule, with the due time each came of, the newest first", () =>
    withApp((home) =>
      onApp(home, (workspace) =>
        Effect.gen(function* () {
          const client = yield* triggersClient
          yield* registerClocky
          yield* client.SaveRule({ rule: dailyRule("daily", workspace), alone: null })
          yield* client.SaveRule({ rule: dailyRule("other", workspace), alone: null })
          const late = yield* dueOf("daily", NINE, 52)
          yield* dueOf("other", NINE)
          const onTime = yield* dueOf("daily", NINE + DAY)
          const settled = (all: ReadonlyArray<Firing>) =>
            all.length === 2 && all.every((one) => one.status !== "launching")
          const daily = yield* first(
            client.WatchFirings({ owner: "core", rule: "daily", after: 0, limit: 10 }),
            settled,
          )
          assert.deepStrictEqual(
            daily.map((one) => [one.event.id, one.rule, one.due]),
            [
              [onTime, "daily", { at: NINE + DAY, lateMinutes: 0, missed: 0, why: "onTime" }],
              [late, "daily", { at: NINE, lateMinutes: 52, missed: 1, why: "off" }],
            ],
          )
          // Its limit: the newest; after a moment: those that fired after it.
          const newest = yield* first(
            client.WatchFirings({ owner: "core", rule: "daily", after: 0, limit: 1 }),
          )
          assert.deepStrictEqual(
            newest.map((one) => one.event.id),
            [onTime],
          )
          const after = yield* first(
            client.WatchFirings({
              owner: "core",
              rule: "daily",
              after: daily[1]?.at ?? 0,
              limit: 10,
            }),
          )
          assert.deepStrictEqual(
            after.map((one) => one.event.id),
            [onTime],
          )
          // Every rule of the owner; another owner's none.
          const mine = yield* first(
            client.WatchFirings({ owner: "core", after: 0, limit: 500 }),
            (all) => all.length === 3,
          )
          assert.sameMembers(
            mine.map((one) => one.rule),
            ["daily", "daily", "other"],
          )
          assert.deepStrictEqual(
            yield* first(client.WatchFirings({ owner: "probe", after: 0, limit: 10 })),
            [],
          )
        }),
      ),
    ),
  )
})

describe("a rule whose plugin is not listed", () => {
  it.live(
    "does not start after a restart that leaves its plugin out, and starts once it is back",
    () =>
      withApp((home) =>
        Effect.gen(function* () {
          /** A due time of Tally's rule `daily`, then what came of it. */
          const dueOfTally = (dueAt: number) =>
            Effect.gen(function* () {
              const event = yield* Effect.flatMap(Events, (events) =>
                events.dispatch(
                  dueEventOf({
                    alarm: "rule/tally/daily",
                    dueAt,
                    lateMs: 0,
                    missed: 0,
                    why: "onTime",
                    run: true,
                  }),
                ),
              )
              const client = yield* triggersClient
              const firings = client.WatchAutomations().pipe(Stream.map((view) => view.firings))
              return yield* fire(firings, event.event.id, "daily", "tally", heldNow)
            })
          // Tally listed: a rule of its own that I let start alone starts at its due time.
          const saved = yield* onApp(
            home,
            (workspace) =>
              Effect.gen(function* () {
                yield* registerClocky
                const client = yield* triggersClient
                yield* (yield* Rules).save("tally", dailyRule("daily", workspace))
                const view = yield* first(client.WatchAutomations(), (it: AutomationsView) =>
                  it.rules.some((one) => one.owner === "tally" && one.sight !== null),
                )
                const sight = view.rules.find((one) => one.owner === "tally")?.sight
                if (sight == null) return yield* Effect.die(new Error("no sight"))
                yield* client.AllowAlone({ owner: "tally", rule: "daily", seen: seenOf(sight) })
                const fired = yield* dueOfTally(NINE)
                assert.strictEqual(fired.outcome, "started")
                return (yield* (yield* Rules).list).find((one) => one.owner === "tally")
              }),
            [TALLY],
          )
          // Tally left out: its rule stays as it was, and its due time does not start it.
          yield* onApp(home, () =>
            Effect.gen(function* () {
              yield* registerClocky
              const skipped = yield* dueOfTally(NINE + DAY)
              assert.deepStrictEqual(
                [skipped.outcome, keyOf(skipped.note)],
                ["skipped", "core.triggers.note.ownerGone"],
              )
              const kept = (yield* (yield* Rules).list).find((one) => one.owner === "tally")
              assert.deepStrictEqual(kept, saved)
            }),
          )
          // Back: it starts alone again, as I let it.
          yield* onApp(
            home,
            () =>
              Effect.gen(function* () {
                yield* registerClocky
                const fired = yield* dueOfTally(NINE + 2 * DAY)
                assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
              }),
            [TALLY],
          )
        }),
      ),
  )
})

/** Quiet for a minute, five at most: no test waits for it, each moves its clock (`later`). */
const GATHER = { quietMs: 60_000, atMostMs: 300_000 }

/** `count` events on `entity`, one after the other; the ids, the last one last. */
const burst = (count: number, entity: EntityRef = THING) =>
  Effect.forEach(Array.from({ length: count }), () => ping(entity))

/** Waits until each thing of `counts` (by id) holds that many events, and nothing else does. */
const holding = (counts: Readonly<Record<string, number>>) =>
  Effect.flatMap(Rules, (rules) =>
    first(rules.gatheringChanges, (held) => {
      const now = held.map((one) => [one.target?.id, one.count] as const)
      return (
        now.length === Object.keys(counts).length &&
        now.every(([id, count]) => counts[id ?? ""] === count)
      )
    }).pipe(Effect.timeout("10 seconds")),
  )

/** Two minutes later on `time`, as the core's clock sees it: what is held is quiet by then. */
const later = (time: ReturnType<typeof movableClock>) =>
  time.move(120_000).pipe(Effect.andThen(Effect.flatMap(Alarms, (alarms) => alarms.look)))

/** The firings kept, the oldest first: their status, how many events each stands for, its event. */
const firedSoFar = Effect.flatMap(Rules, (rules) =>
  Effect.map(rules.firings, (all) =>
    all.toReversed().map((one) => [one.status, one.gathered, one.event.id] as const),
  ),
)

const quickly = (run: Run) => run.status === "succeeded"

describe("a rule that gathers its events", () => {
  it.live("a burst starts one run; what happens during it starts one after it, by target", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        () =>
          Effect.gen(function* () {
            const client = yield* coreClient
            yield* saveAlone(rule("hold", { gather: GATHER }))
            const last = (yield* burst(20)).at(-1) ?? ""
            yield* holding({ 1: 20 })
            assert.deepStrictEqual(yield* firedSoFar, [])
            yield* later(time)
            const fired = yield* firingOf(last)
            assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
            assert.strictEqual(fired.run, ruleRunIdOf("core/r-1", last))
            yield* runWhen(fired.run ?? "", running)
            yield* holding({})

            // During the run, due already: held, and none skipped as busy. Another thing goes on.
            const during = (yield* burst(3)).at(-1) ?? ""
            yield* holding({ 1: 3 })
            const elsewhere = yield* ping(thing("2"))
            yield* holding({ 1: 3, 2: 1 })
            // The page counts them, both things together; none once they are gone.
            const heldIs = (held: number | undefined) =>
              first(client.WatchAutomations(), (view) => view.rules[0]?.held === held).pipe(
                Effect.timeout("10 seconds"),
              )
            yield* heldIs(4)
            yield* later(time)
            assert.strictEqual((yield* firingOf(elsewhere)).outcome, "started")
            yield* holding({ 1: 3 })
            assert.deepStrictEqual(yield* firedSoFar, [
              ["launched", 20, last],
              ["launched", 1, elsewhere],
            ])

            // It ends: what it held starts at once, once.
            yield* client.StopRun({ id: fired.run ?? "" })
            const after = yield* firingOf(during)
            assert.strictEqual(after.outcome, "started")
            yield* holding({})
            assert.deepStrictEqual(yield* firedSoFar, [
              ["launched", 20, last],
              ["launched", 1, elsewhere],
              ["launched", 3, during],
            ])
            yield* heldIs(undefined)
          }),
        [],
        time,
      )
    }),
  )

  it.live(
    "a restart in the middle neither loses nor doubles an event",
    () =>
      withApp((home) => {
        const time = movableClock()
        const rulesPath = join(home, RULES_FILE_NAME)
        const firingsPath = join(home, FIRINGS_FILE_NAME)
        const read = (path: string) => JSON.parse(readFileSync(path, "utf8"))
        const daive = <A, E, R>(test: () => Effect.Effect<A, E, R>) => onApp(home, test, [], time)
        return Effect.gen(function* () {
          const five = yield* daive(() =>
            Effect.gen(function* () {
              yield* saveAlone(rule("quick", { gather: GATHER }))
              const ids = yield* burst(5)
              yield* holding({ 1: 5 })
              return ids
            }),
          )
          // Held on disk; as if it had stopped with the second event read, the three others not.
          const kept = read(rulesPath)
          assert.strictEqual(kept.gathering[0].count, 5)
          assert.strictEqual(kept.readUpTo.id, five[4])
          const second = kept.gathering[0].first.at + 1
          const cut = { id: five[1], name: "custom.ping", at: second }
          writeFileSync(
            rulesPath,
            JSON.stringify({
              ...kept,
              readUpTo: { id: five[1], at: second },
              gathering: [{ ...kept.gathering[0], count: 2, last: cut }],
            }),
          )
          // Long after it was due: the unread ones are read first, then all of them start one run.
          yield* time.move(3_600_000)
          const six = yield* daive(() =>
            Effect.gen(function* () {
              const fired = yield* firingOf(five[4] ?? "")
              yield* runWhen(fired.run ?? "", quickly)
              yield* holding({})
              assert.deepStrictEqual(yield* firedSoFar, [["launched", 5, five[4] ?? ""]])
              const ids = yield* burst(2)
              yield* holding({ 1: 2 })
              return ids
            }),
          )
          // Stopped again between the firing kept and its run made: it starts now, once.
          const firings = read(firingsPath)
          const [before] = firings.firings
          const launching = {
            ...before,
            id: `core/r-1@${six[1]}`,
            event: { ...before.event, id: six[1] },
            status: "launching",
            run: null,
            gathered: 2,
          }
          writeFileSync(firingsPath, JSON.stringify({ ...firings, firings: [launching, before] }))
          yield* time.move(3_600_000)
          yield* daive(() =>
            Effect.gen(function* () {
              const fired = yield* firingOf(six[1] ?? "")
              yield* runWhen(fired.run ?? "", quickly)
              yield* holding({})
            }),
          )
          // And between its run made and what it held let go: held no more, nothing starts again.
          const held = kept.gathering[0]
          writeFileSync(
            rulesPath,
            JSON.stringify({
              ...read(rulesPath),
              gathering: [{ ...held, count: 2, last: { ...held.last, id: six[1] } }],
            }),
          )
          yield* daive(() =>
            Effect.gen(function* () {
              yield* holding({})
              yield* ping(thing("2"))
              yield* holding({ 2: 1 })
              yield* later(time)
              yield* holding({})
              assert.deepStrictEqual(
                (yield* firedSoFar).map(([status, count]) => [status, count]),
                [
                  ["launched", 5],
                  ["launched", 2],
                  ["launched", 1],
                ],
              )
            }),
          )
        })
      }),
    // Four Daives start one after the other.
    180_000,
  )

  it.live("after a restart, what it held waits for its kind of target to be there", () =>
    withApp((home) => {
      const time = movableClock()
      return Effect.gen(function* () {
        const last = yield* onApp(
          home,
          () =>
            Effect.gen(function* () {
              yield* saveAlone(rule("quick", { gather: GATHER }))
              const ids = yield* burst(5)
              yield* holding({ 1: 5 })
              return ids.at(-1) ?? ""
            }),
          [],
          time,
        )
        // Due as Daive starts, its action there before the plugin of its target.
        yield* time.move(3_600_000)
        yield* Effect.gen(function* () {
          const listed = yield* first((yield* coreClient).WatchWorkspaces())
          const catalog = yield* Catalog
          yield* catalog.registerActionKind("probe", probeKind)
          yield* Effect.sleep("1 second")
          assert.deepStrictEqual(yield* firedSoFar, [])
          yield* catalog.registerTargetKind("probe", thingKind(listed[0]?.id ?? ""))
          assert.strictEqual((yield* firingOf(last)).outcome, "started")
          yield* holding({})
          assert.deepStrictEqual(yield* firedSoFar, [["launched", 5, last]])
        }).pipe(
          Effect.provide(TestApp({ home }).pipe(Layer.provideMerge(time.layer))),
          Effect.scoped,
        )
      })
    }),
  )

  it.live("an event past the depth or its run's cap is skipped alone, never with the others", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        () =>
          Effect.gen(function* () {
            yield* setGuardrails({ depth: 3, perRun: 1 })
            yield* saveAlone(rule("quick", { gather: GATHER }))
            const mine = yield* ping()
            yield* holding({ 1: 1 })
            const tooDeep = yield* ping(THING, { root: "r-0", depth: 3 })
            const skipped = yield* firingOf(tooDeep)
            assert.deepStrictEqual(
              [skipped.outcome, keyOf(skipped.note)],
              ["skipped", "core.triggers.note.depth"],
            )
            yield* holding({ 1: 1 })
            yield* later(time)
            const fired = yield* firingOf(mine)
            assert.strictEqual(fired.outcome, "started")
            yield* runWhen(fired.run ?? "", quickly)

            // The run tree has its one start: what it makes happen next is skipped apart too.
            const chained = yield* ping(THING, { root: "r-1", depth: 1 })
            yield* holding({ 1: 1 })
            yield* later(time)
            yield* runWhen((yield* firingOf(chained)).run ?? "", quickly)
            const other = yield* ping()
            yield* holding({ 1: 1 })
            const capped = yield* firingOf(yield* ping(THING, { root: "r-1", depth: 1 }))
            assert.strictEqual(keyOf(capped.note), "core.triggers.note.perRun")
            yield* later(time)
            assert.strictEqual((yield* firingOf(other)).outcome, "started")
            yield* holding({})
          }),
        [],
        time,
      )
    }),
  )

  it.live("a burst whose run reached its cap while it was held waits for my go-ahead, whole", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        () =>
          Effect.gen(function* () {
            yield* setGuardrails({ perRun: 1 })
            yield* saveAlone(rule("quick", { gather: GATHER }))
            const scope = { root: "r-1", depth: 1 }
            // Not reached yet: all are held, one of them from outside of that run.
            const first = yield* ping(THING, scope)
            yield* ping(thing("2"))
            const last = yield* ping(thing("2"), scope)
            const alone = yield* ping(thing("3"), scope)
            yield* holding({ 1: 1, 2: 2, 3: 1 })
            yield* later(time)
            assert.strictEqual((yield* firingOf(first)).outcome, "started")
            const waits = yield* firingOf(last)
            assert.deepStrictEqual(
              [waits.outcome, waits.mode, keyOf(waits.note)],
              ["held", "ask", "core.triggers.note.perRunWaits"],
            )
            // Alone, it is of that run and nothing else: skipped, as when it arrives past the cap.
            const skipped = yield* firingOf(alone)
            assert.deepStrictEqual(
              [skipped.outcome, keyOf(skipped.note)],
              ["skipped", "core.triggers.note.perRun"],
            )
            yield* holding({})
          }),
        [],
        time,
      )
    }),
  )

  for (const alone of [true, false]) {
    it.live(
      `an action that works in no workspace never overlaps itself, ${alone ? "started alone" : "asking first"}`,
      () =>
        withApp((home) => {
          const time = movableClock()
          return onApp(
            home,
            () =>
              Effect.gen(function* () {
                yield* (yield* Catalog).registerActionKind("probe", {
                  kind: "nowhere",
                  label: literal("Nowhere"),
                  withoutWorkspace: true,
                  definitions: Stream.concat(
                    Stream.make([
                      {
                        ...definition("digest"),
                        bindings: [],
                        placement: { _tag: "NoWorkspace" as const },
                      },
                    ]),
                    Stream.never,
                  ),
                  start: () => Effect.never,
                })
                const spec = rule("digest", {
                  subject: { kind: "nowhere", name: "digest" },
                  gather: GATHER,
                })
                if (alone) yield* saveAlone(spec)
                else yield* (yield* triggersClient).SaveRule({ rule: spec, alone: null })
                const rules = yield* Rules
                const held = (count: number) =>
                  first(
                    rules.gatheringChanges,
                    (all) => all.reduce((sum, one) => sum + one.count, 0) === count,
                  ).pipe(Effect.timeout("10 seconds"))
                const before = yield* ping(null)
                yield* held(1)
                yield* later(time)
                const fired = yield* firingOf(before)
                assert.strictEqual(fired.outcome, alone ? "started" : "held")
                const run = fired.run ?? ""
                if (alone) yield* runWhen(run, running)
                // What comes next is due, and held behind that run.
                yield* ping(null)
                const last = yield* ping(null)
                yield* held(2)
                yield* later(time)
                yield* Effect.sleep("500 millis")
                yield* held(2)
                assert.deepStrictEqual(yield* firedSoFar, [["launched", 1, before]])
                yield* (yield* coreClient).StopRun({ id: run })
                assert.strictEqual((yield* firingOf(last)).outcome, alone ? "started" : "held")
                assert.deepStrictEqual(yield* firedSoFar, [
                  ["launched", 1, before],
                  ["launched", 2, last],
                ])
              }),
            [],
            time,
          )
        }),
    )
  }

  it.live("events about no entity start a run in each workspace they happened in", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        (api) =>
          Effect.gen(function* () {
            const client = yield* coreClient
            yield* makeRepo(`${home}/user-home`, "web").pipe(Effect.provide(WorkspacePortsAt(home)))
            const web = (yield* client.AddWorkspace({ path: "~/web" })).id
            const catalog = yield* Catalog
            yield* catalog.registerActionKind("probe", {
              kind: "place",
              label: literal("Place"),
              definitions: Stream.concat(
                Stream.make([{ ...definition("work"), bindings: [{ kind: WORKSPACE_KIND }] }]),
                Stream.never,
              ),
              start: () => Effect.never,
            })
            const launcher = yield* Launcher
            const place: Subject = { kind: "place", name: "work" }
            // A run in each workspace, in which the events happen.
            const runIn = (workspace: string) =>
              Effect.map(
                launcher.launchByRule(
                  {
                    ...rule("work", { id: "seed", subject: place }),
                    owner: "core",
                    since: 0,
                    createdAt: 0,
                    updatedAt: 0,
                    allowed: null,
                  },
                  { event: `ev-${workspace}`, depth: 1, target: null, workspace },
                ),
                (run) => run.id,
              )
            const inApi = yield* runIn(api)
            const inWeb = yield* runIn(web)
            const rules = yield* Rules
            const held = (counts: ReadonlyArray<readonly [string, number]>) =>
              first(
                rules.gatheringChanges,
                (all) =>
                  JSON.stringify(all.map((one) => [one.workspace, one.count])) ===
                  JSON.stringify(counts),
              ).pipe(Effect.timeout("10 seconds"))
            yield* saveAlone(rule("work", { subject: place, gather: GATHER }))
            yield* client.StopRun({ id: inApi })
            const before = yield* ping(null, { run: inApi, root: inApi, depth: 0 })
            yield* held([[api, 1]])
            yield* later(time)
            const working = yield* firingOf(before)
            yield* runWhen(working.run ?? "", running)

            // While it works in one workspace, what happens in the other does not wait for it.
            yield* client.StopRun({ id: inWeb })
            yield* ping(null, { run: inApi, root: inApi, depth: 0 })
            const last = yield* ping(null, { run: inWeb, root: inWeb, depth: 0 })
            yield* held([
              [api, 1],
              [web, 1],
            ])
            yield* later(time)
            const elsewhere = yield* firingOf(last)
            const run = yield* runWhen(elsewhere.run ?? "", running)
            assert.strictEqual(run.placement.workspace, web)
            yield* held([[api, 1]])
            yield* client.StopRun({ id: working.run ?? "" })
            yield* held([])
            assert.deepStrictEqual(
              (yield* firedSoFar).map(([status, count]) => [status, count]),
              [
                ["launched", 1],
                ["launched", 1],
                ["launched", 1],
              ],
            )
          }),
        [],
        time,
      )
    }),
  )

  it.live("a burst starts with what its last event says, and my yes holds what it takes", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        () =>
          Effect.gen(function* () {
            yield* (yield* Catalog).registerActionKind("probe", {
              kind: "told",
              label: literal("Told"),
              definitions: Stream.concat(
                Stream.make([
                  {
                    ...definition("note"),
                    inputs: [{ name: "said", type: "string" as const, label: literal("Said") }],
                  },
                ]),
                Stream.never,
              ),
              start: () => Effect.void,
            })
            const says = (said: string, trust: "own" | "outside") =>
              Effect.flatMap(Events, (events) =>
                events.dispatch({
                  name: "custom.ping",
                  data: { said },
                  source: { owner: "probe" },
                  trust,
                  entity: THING,
                }),
              ).pipe(Effect.map((dispatched) => dispatched.event.id))
            const spec = rule("note", {
              subject: { kind: "told", name: "note" },
              inputs: { said: "fixed" },
              inputsFrom: { said: "said" },
              gather: GATHER,
            })
            yield* saveAlone(spec)
            yield* says("first", "outside")
            yield* says("second", "own")
            const last = yield* says("last", "own")
            yield* holding({ 1: 3 })
            yield* later(time)
            const fired = yield* firingOf(last)
            assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
            const run = yield* runWhen(fired.run ?? "", quickly)
            // One of the burst came from outside: so does what the run is given of it.
            assert.isTrue(run.readOutside)
            assert.deepStrictEqual(
              run.inputs.map(({ name, value, trust }) => ({ name, value, trust })),
              [{ name: "said", value: "last", trust: "outside" }],
            )

            const client = yield* triggersClient
            yield* client.SaveRule({ rule: { ...spec, inputsFrom: { said: "other" } } })
            const view = yield* first(client.WatchAutomations())
            assert.strictEqual(view.rules[0]?.standing, "changed")
          }),
        [],
        time,
      )
    }),
  )

  it.live("its own cap of the day, over the common one and under it; past it, one run waits", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        () =>
          Effect.gen(function* () {
            yield* setGuardrails({ perRuleDay: 1 })
            yield* saveAlone(rule("quick", { gather: GATHER, perDay: 3 }))
            const next = Effect.gen(function* () {
              const event = yield* ping()
              yield* holding({ 1: 1 })
              yield* later(time)
              return yield* firingOf(event)
            })
            for (let i = 0; i < 3; i++) {
              // Over the common cap, then, the third, under it.
              if (i === 2) yield* setGuardrails({ perRuleDay: 50 })
              const fired = yield* next
              assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
              yield* runWhen(fired.run ?? "", quickly)
            }
            const past = yield* next
            assert.deepStrictEqual(
              [past.outcome, past.mode, keyOf(past.note)],
              ["held", "ask", "core.triggers.note.capReached"],
            )
            // What follows is held behind the run that waits for me: never a second one.
            yield* burst(4)
            yield* holding({ 1: 4 })
            const elsewhere = yield* ping(thing("2"))
            yield* later(time)
            yield* firingOf(elsewhere)
            yield* holding({ 1: 4 })
            assert.strictEqual((yield* firedSoFar).length, 5)
            // Cancelled, what is held takes its turn.
            yield* (yield* coreClient).StopRun({ id: past.run ?? "" })
            yield* holding({})
            assert.strictEqual((yield* firedSoFar).at(-1)?.[1], 4)
          }),
        [],
        time,
      )
    }),
  )

  it.live("my yes falls when how it gathers or its cap changes; at a time, it has neither", () =>
    withApp((home) =>
      onApp(home, (workspace) =>
        Effect.gen(function* () {
          const client = yield* triggersClient
          const spec = rule("quick", { gather: GATHER, perDay: 40 })
          const standing = (saved: RuleSpec) =>
            Effect.gen(function* () {
              yield* client.SaveRule({ rule: saved })
              const view = yield* first(client.WatchAutomations(), (it: AutomationsView) =>
                it.rules.some((one) => one.sight !== null),
              )
              return view.rules[0]?.standing
            })
          yield* saveAlone(spec)
          assert.strictEqual(yield* standing({ ...spec, name: "Renamed" }), "alone")
          const quicker = { ...spec, gather: { ...GATHER, quietMs: 30_000 } }
          assert.strictEqual(yield* standing(quicker), "changed")
          assert.strictEqual(yield* standing(spec), "alone")
          assert.strictEqual(yield* standing({ ...spec, perDay: 41 }), "changed")
          const { gather: _, ...once } = spec
          assert.strictEqual(yield* standing(once), "changed")

          // What a plugin saves goes through no schema: refused all the same.
          const rules = yield* Rules
          const refused = (patch: Partial<RuleSpec>) =>
            Effect.map(Effect.flip(rules.save("probe", rule("quick", patch))), (one) =>
              keyOf(one.message),
            )
          const schedule = {
            when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
            late: DEFAULT_LATE,
          } as const
          const scheduled = { on: [], workspace, schedule }
          const key = "core.triggers.refused.gatherSchedule"
          assert.strictEqual(yield* refused({ ...scheduled, gather: GATHER }), key)
          assert.strictEqual(yield* refused({ ...scheduled, perDay: 5 }), key)
          assert.strictEqual(
            yield* refused({ gather: { quietMs: 60_000, atMostMs: 30_000 } }),
            "core.triggers.refused.gather",
          )
          assert.strictEqual(yield* refused({ perDay: 101 }), "core.triggers.refused.perDay")
        }),
      ),
    ),
  )

  it.live("turned off, or saved with other conditions, it drops what it held", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          const client = yield* triggersClient
          const spec = rule("quick", { gather: GATHER })
          yield* client.SaveRule({ rule: spec, alone: null })
          yield* burst(2)
          yield* holding({ 1: 2 })
          yield* client.SaveRule({ rule: { ...spec, name: "Renamed" } })
          yield* holding({ 1: 2 })
          yield* client.SaveRule({ rule: { ...spec, enabled: false } })
          yield* holding({})
          yield* client.SaveRule({ rule: spec })
          yield* ping()
          yield* holding({ 1: 1 })
          yield* client.SaveRule({ rule: { ...spec, where: { mine: true } } })
          yield* holding({})
          yield* client.SaveRule({ rule: spec })
          yield* ping()
          yield* holding({ 1: 1 })
          yield* client.DeleteRule({ id: "r-1" })
          yield* holding({})
          assert.deepStrictEqual(yield* firedSoFar, [])
        }),
      ),
    ),
  )

  it.live("a dry run gathers the same way", () =>
    withApp((home) => {
      const time = movableClock()
      return onApp(
        home,
        () =>
          Effect.gen(function* () {
            yield* (yield* Catalog).registerActionKind("probe", {
              kind: "dry",
              label: literal("Dry"),
              dryRuns: true,
              definitions: Stream.concat(Stream.make([definition("look")]), Stream.never),
              start: () => Effect.never,
            })
            const client = yield* triggersClient
            const spec = rule("look", { gather: GATHER, start: "shadow" })
            yield* client.SaveRule({ rule: { ...spec, subject: { kind: "dry", name: "look" } } })
            const last = (yield* burst(3)).at(-1) ?? ""
            yield* holding({ 1: 3 })
            yield* later(time)
            const fired = yield* firingOf(last)
            assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "shadow"])
            const run = yield* runWhen(fired.run ?? "", running)
            assert.isTrue(run.grant.shadow)
            const during = (yield* burst(2)).at(-1) ?? ""
            yield* holding({ 1: 2 })
            yield* later(time)
            yield* (yield* coreClient).StopRun({ id: run.id })
            assert.strictEqual((yield* firingOf(during)).mode, "shadow")
            yield* holding({})
            assert.deepStrictEqual(yield* firedSoFar, [
              ["launched", 3, last],
              ["launched", 2, during],
            ])
          }),
        [],
        time,
      )
    }),
  )
})

/**
 * The kind `read`: `well` sends Claude a message and ends with its answer; `badly` fails after it.
 */
const readKind: ActionKind = {
  kind: "read",
  label: literal("Read"),
  definitions: Stream.concat(Stream.make(["well", "badly"].map(definition)), Stream.never),
  start: (scope) =>
    Effect.gen(function* () {
      const session = yield* scope.openSession({ permissionMode: "default" })
      const over = yield* Effect.forkChild(
        session.watch.pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runDrain,
        ),
      )
      yield* session.send("Read it")
      yield* Fiber.join(over)
      if (scope.run.subject.name === "badly") {
        yield* new RunFailed({ message: literal("It failed") })
      }
    }).pipe(Effect.catchTag("Refused", ({ message }) => Effect.fail(new RunFailed({ message })))),
}

describe("a quiet rule", () => {
  it.live("tells nothing of a run that ends well, nor its session; a wait and a failure tell", () =>
    withApp((home) =>
      onApp(home, () =>
        Effect.gen(function* () {
          yield* (yield* Catalog).registerActionKind("probe", readKind)
          const client = yield* coreClient
          const reads = (name: string, patch: Partial<RuleSpec> = {}) =>
            rule(name, { subject: { kind: "read", name }, ...patch })
          /** The run `event` started, once it ended, and the notices kept about it by then. */
          const ended = (event: string, status: Run["status"]) =>
            Effect.gen(function* () {
              const fired = yield* firingOf(event)
              return yield* runWhen(fired.run ?? "", (run) => run.status === status)
            })
          const toldOf = (run: Run) =>
            Effect.map(first(client.WatchNotifications()), (all) => {
              const keys = [runNoticeKey(run.id), ...run.sessions.map(sessionNoticeKey)]
              return all
                .flatMap((one) => (keys.includes(one.key ?? "") ? [one.kind] : []))
                .toSorted()
            })

          yield* saveAlone(reads("well", { quiet: true }))
          const quiet = yield* ended(yield* ping(), "succeeded")
          assert.strictEqual(quiet.sessions.length, 1)

          // The same rule, no longer quiet: both tell. By then the quiet one's would be kept.
          yield* saveAlone(reads("well"))
          const loud = yield* ended(yield* ping(), "succeeded")
          yield* noticeOf(loud.id, (one) => one.kind === "run.succeeded")
          assert.deepStrictEqual(yield* toldOf(loud), ["run.succeeded", "session.finished"])
          assert.deepStrictEqual(yield* toldOf(quiet), [])

          yield* saveAlone(reads("badly", { quiet: true }))
          const failed = yield* ended(yield* ping(), "failed")
          yield* noticeOf(failed.id, (one) => one.kind === "run.failed")

          // Asking first, it waits for me and says so; my go-ahead changes nothing of its silence.
          const triggers = yield* triggersClient
          yield* triggers.SaveRule({ rule: reads("well", { quiet: true }), alone: null })
          const held = yield* firingOf(yield* ping())
          yield* noticeOf(held.run ?? "", (one) => one.kind === "run.waiting")
          const { request } = yield* runWhen(held.run ?? "", () => true)
          yield* client.ApproveRuns({ runs: [{ id: held.run ?? "", seen: request.seen }] })
          const released = yield* runWhen(held.run ?? "", (run) => run.status === "succeeded")
          assert.notInclude(yield* toldOf(released), "run.succeeded")
          assert.notInclude(yield* toldOf(released), "session.finished")
        }),
      ),
    ),
  )
})
