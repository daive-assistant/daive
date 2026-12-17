import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  DEFAULT_AUTOMATIONS,
  type EntityRef,
  type EventScope,
  type Firing,
  type LaunchRequest,
  literal,
  type NewNotification,
  type RuleSpec,
  type Run,
  TriggerRpcs,
  type Workspace,
} from "@daive/sdk/contracts"
import { type ActionKind, RunFailed, type TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Layer, Option, Stream } from "effect"
import { RpcTest } from "effect/rpc"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import {
  AutomationNotices,
  automationNoticeKey,
  FIRINGS_FILE_NAME,
  RULES_FILE_NAME,
  Rules,
  rulesFacetOf,
  TriggerEngine,
  TriggerHandlers,
  TriggersLive,
  triggersFacetOf,
} from "../../../src/server/triggers/index.ts"
import { keyOf } from "../../helpers.ts"
import { requestFor, runsApp, runWhen, withHome, workspaceAt } from "../runs/runsKit.ts"

const ISSUE_7 = { kind: "acme.issue", id: "7" } as const
const ISSUE_8 = { kind: "acme.issue", id: "8" } as const
const TRIAGE = { kind: "acme", name: "triage" } as const

/** An issue of a tracker, in the workspace `api`. */
const issueKind: TargetKind<{ readonly id: string }> = {
  kind: "issue",
  label: literal("Issue"),
  plural: literal("Issues"),
  trust: "team",
  fields: {},
  identify: ({ id }) => ({ id, label: `#${id}`, title: id, url: null, href: null, name: id }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace: "api" }),
}

const triage: ActionDef = {
  name: "triage",
  label: literal("Triage"),
  description: literal("Triage"),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "acme.issue" }],
  effects: "read",
  issues: [],
}

/** The issue kind and an action kind `acme` whose one action, `triage`, runs `body`. */
const registerAcme = (body: ActionKind["start"]) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("acme", issueKind)
    yield* catalog.registerActionKind("acme", {
      kind: "acme",
      label: literal("Acme"),
      definitions: Stream.concat(Stream.make([triage]), Stream.never),
      start: body,
    })
  })

/** A rule of the plugin `acme` that launches `triage` on `custom.ping`, alone. */
const rule = (patch: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "r-1",
  name: "Ping",
  enabled: true,
  on: ["custom.ping"],
  where: {},
  subject: TRIAGE,
  inputs: {},
  mode: "auto",
  ...patch,
})

/** Records `custom.ping` about `entity` (none: `null`), with `data` and `scope`; its id. */
const ping = (
  entity: EntityRef | null = ISSUE_7,
  data: Readonly<Record<string, string>> = {},
  scope?: EventScope,
) =>
  Effect.flatMap(Events, (events) =>
    events.dispatch({
      name: "custom.ping",
      data,
      source: { owner: "acme" },
      trust: "own",
      ...(entity === null ? {} : { entity }),
      ...(scope === undefined ? {} : { scope }),
    }),
  ).pipe(Effect.map((dispatched) => dispatched.event.id))

/** The firing of the rule `id` of `owner` for `event`, once it settled. */
const firingOf = (event: string, id = "r-1", owner = "acme") =>
  Effect.flatMap(Rules, (rules) =>
    rules.view.pipe(
      Stream.map((view) =>
        view.firings.find(
          (one) => one.id === `${owner}/${id}@${event}` && one.status !== "launching",
        ),
      ),
      Stream.filter((one): one is Firing => one !== undefined),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
      Effect.timeout("10 seconds"),
    ),
  )

const succeeded = (run: Run) => run.status === "succeeded"

const setGuardrails = (patch: Partial<typeof DEFAULT_AUTOMATIONS>) =>
  Effect.flatMap(Preferences, (preferences) =>
    preferences.set({ automations: { ...DEFAULT_AUTOMATIONS, ...patch } }),
  )

/** What the triggers told: the notices sent, and the keys of those read since. */
interface Told {
  readonly notices: Array<NewNotification>
  readonly ended: Array<string>
}

const told = (): Told => ({ notices: [], ended: [] })

const RecordedAutomationNotices = (kept: Told) =>
  Layer.succeed(
    AutomationNotices,
    AutomationNotices.of({
      notify: (notice) => Effect.sync(() => void kept.notices.push(notice)),
      ended: (key) => Effect.sync(() => void kept.ended.push(key)),
    }),
  )

/** The runs context wired by hand with the triggers context on it, its RPCs served. */
const triggersApp = (
  home: string,
  workspaces: ReadonlyArray<Workspace>,
  kept = told(),
  launcher: (real: Launcher["Service"]) => Launcher["Service"] = (real) => real,
) =>
  TriggerHandlers.pipe(
    Layer.provideMerge(TriggersLive),
    Layer.provideMerge(RecordedAutomationNotices(kept)),
    // The launcher the engine is given: the real one, or one the test changes.
    Layer.provideMerge(
      Layer.effect(
        Launcher,
        Effect.gen(function* () {
          return launcher(yield* Launcher)
        }),
      ),
    ),
    Layer.provideMerge(runsApp(home, workspaces)),
  )

describe("the firing engine", () => {
  it.live("fires a rule on its event alone, as a rule I saved; one that asks first waits", () =>
    withHome((home, folder) => {
      const kept = told()
      return Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const rules = yield* Rules
        // Alone: a rule of mine (a plugin's always asks first).
        const saved = yield* rules.save("core", rule())
        assert.strictEqual(saved.owner, "core")
        yield* rules.save("acme", rule({ id: "r-2", where: { branch: "main" } }))
        yield* rules.save("acme", rule({ id: "r-3", mode: "queue" }))
        yield* rules.save("acme", rule({ id: "r-4", enabled: false }))

        const event = yield* ping(ISSUE_7, { branch: "feature" })
        const fired = yield* firingOf(event, "r-1", "core")
        assert.strictEqual(fired.status, "launched")
        assert.deepStrictEqual(fired.target, ISSUE_7)
        assert.strictEqual(fired.depth, 1)
        const run = yield* runWhen(fired.run ?? "", succeeded)
        // Alone: approved (I saved it), attended, not released by me.
        assert.deepStrictEqual(run.launchedBy, {
          _tag: "Rule",
          rule: "core/r-1",
          event,
          approved: true,
          depth: 1,
          name: "Ping",
        })
        assert.isTrue(run.attended)
        assert.deepStrictEqual(
          run.targets.target?.map((one) => one.id),
          ["7"],
        )
        // In `queue`, it waits for my go-ahead, launches nothing, and tells me once.
        const queued = yield* firingOf(event, "r-3")
        assert.strictEqual(queued.status, "queued")
        assert.isNull(queued.run)
        yield* Effect.sleep("50 millis")
        assert.deepStrictEqual(
          kept.notices.map((one) => [one.kind, one.key, one.href]),
          [["automation.waiting", automationNoticeKey("acme/r-3"), "/automations"]],
        )
        // A `where` that does not hold, or a rule disabled, fires nothing.
        const all = yield* rules.firings
        assert.isFalse(all.some((one) => one.rule === "r-2" || one.rule === "r-4"))
        // Its run's events carry the chain: the event that caused it, one rule deep.
        const events = yield* (yield* Events).view({ root: run.id })
        const started = events.events.find((one) => one.name === "core.run.started")
        assert.strictEqual(started?.scope?.cause, event)
        assert.strictEqual(started?.scope?.depth, 1)

        const client = yield* RpcTest.makeClient(TriggerRpcs)
        const view = Option.getOrThrow(yield* Stream.runHead(client.WatchAutomations()))
        assert.deepStrictEqual(
          view.rules.map((one) => one.id),
          ["r-1", "r-2", "r-3", "r-4"],
        )
        assert.isTrue(view.firings.some((one) => one.run === run.id))
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)], kept)), Effect.scoped)
    }),
  )

  it.live("fires nothing on what Daive made happen, nor on what happened before the rule", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const rules = yield* Rules
        const before = yield* ping()
        yield* rules.save("acme", rule({ mode: "queue" }))
        const own = yield* ping(ISSUE_7, {}, { byDaive: true })
        const after = yield* ping()
        // Read in order: once the last one fired, the others were read.
        assert.strictEqual((yield* firingOf(after)).status, "queued")
        const all = yield* rules.firings
        assert.deepStrictEqual(
          all.map((one) => one.event.id),
          [after],
        )
        assert.notInclude([before, own], all[0]?.event.id)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("fires once per event, across a restart, and a cut launch waits for me", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const workspaces = [workspaceAt("api", folder)]
        const start = registerAcme(() => Effect.void)
        const first = yield* Effect.gen(function* () {
          yield* start
          yield* (yield* Rules).save("acme", rule())
          const event = yield* ping()
          const fired = yield* firingOf(event)
          yield* runWhen(fired.run ?? "", succeeded)
          return { event, fired }
        }).pipe(Effect.provide(triggersApp(home, workspaces)), Effect.scoped)

        // Read again from the start, and a launch a stop cut, as the files hold them.
        const rulesPath = join(home, RULES_FILE_NAME)
        const held = JSON.parse(readFileSync(rulesPath, "utf8"))
        writeFileSync(rulesPath, JSON.stringify({ ...held, readUpTo: { at: 0, id: "" } }))
        const firingsPath = join(home, FIRINGS_FILE_NAME)
        const fired = JSON.parse(readFileSync(firingsPath, "utf8"))
        const cut = {
          ...first.fired,
          id: "acme/r-1@cut",
          event: { ...first.fired.event, id: "cut" },
          status: "launching",
          run: null,
        }
        // The first launch made its run, but the stop came before it was settled.
        const launching = fired.firings.map((one: Firing) =>
          one.id === first.fired.id ? { ...one, status: "launching", run: null } : one,
        )
        writeFileSync(firingsPath, JSON.stringify({ ...fired, firings: [cut, ...launching] }))

        yield* Effect.gen(function* () {
          yield* start
          const rules = yield* Rules
          const recovered = yield* firingOf("cut")
          assert.strictEqual(recovered.status, "queued")
          assert.strictEqual(keyOf(recovered.note), "core.triggers.note.interrupted")
          // Its run was made: launched, never offered to run a second time.
          const made = yield* firingOf(first.event)
          assert.strictEqual(made.status, "launched")
          assert.strictEqual(made.run, first.fired.run)
          // A new event fires; the one read again does not, a second time.
          const next = yield* ping()
          yield* firingOf(next)
          const all = yield* rules.firings
          assert.strictEqual(all.filter((one) => one.event.id === first.event).length, 1)
        }).pipe(Effect.provide(triggersApp(home, workspaces)), Effect.scoped)
      }),
    ),
  )

  it.live(
    "holds to the guardrails: the pause, the cap of the day, the cap of a run, the depth",
    () =>
      withHome((home, folder) =>
        Effect.gen(function* () {
          yield* registerAcme(() => Effect.void)
          yield* (yield* Rules).save("acme", rule())

          yield* setGuardrails({ paused: true })
          const paused = yield* firingOf(yield* ping())
          assert.strictEqual(paused.status, "queued")
          assert.strictEqual(keyOf(paused.note), "core.triggers.note.paused")

          yield* setGuardrails({ perRuleDay: 1 })
          const once = yield* firingOf(yield* ping())
          assert.strictEqual(once.status, "launched")
          yield* runWhen(once.run ?? "", succeeded)
          const twice = yield* firingOf(yield* ping())
          assert.strictEqual(twice.status, "queued")
          assert.strictEqual(keyOf(twice.note), "core.triggers.note.capReached")

          yield* setGuardrails({ perRun: 1 })
          const inRun = yield* firingOf(yield* ping(ISSUE_7, {}, { run: "r-x", root: "r-x" }))
          assert.strictEqual(inRun.status, "launched")
          assert.strictEqual(inRun.root, "r-x")
          yield* runWhen(inRun.run ?? "", succeeded)
          const againInRun = yield* firingOf(yield* ping(ISSUE_7, {}, { run: "r-x", root: "r-x" }))
          assert.strictEqual(againInRun.status, "skipped")
          assert.strictEqual(keyOf(againInRun.note), "core.triggers.note.perRun")

          yield* setGuardrails({ depth: 3 })
          const deep = yield* firingOf(yield* ping(ISSUE_7, {}, { depth: 3 }))
          assert.strictEqual(deep.status, "skipped")
          assert.strictEqual(deep.depth, 4)
          assert.strictEqual(keyOf(deep.note), "core.triggers.note.depth")
        }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
      ),
  )

  it.live(
    "skips while its action runs on the target, waits past the runs alone at once, and when its plan needs me",
    () =>
      withHome((home, folder) =>
        Effect.gen(function* () {
          yield* registerAcme(() => Effect.never)
          const rules = yield* Rules
          yield* rules.save("acme", rule())
          const first = yield* firingOf(yield* ping())
          assert.strictEqual(first.status, "launched")
          yield* runWhen(first.run ?? "", (it) => it.status === "running")
          const busy = yield* firingOf(yield* ping())
          assert.strictEqual(busy.status, "skipped")
          assert.strictEqual(busy.run, first.run)
          assert.strictEqual(keyOf(busy.note), "core.triggers.note.busy")

          // One run launched alone is under way: with a cap of one, the next waits for me.
          yield* setGuardrails({ atOnce: 1 })
          const crowded = yield* firingOf(yield* ping(ISSUE_8))
          assert.strictEqual(crowded.status, "queued")
          assert.strictEqual(keyOf(crowded.note), "core.triggers.note.atOnce")
          // My go-ahead is not held by it.
          const { run } = yield* (yield* RpcTest.makeClient(TriggerRpcs)).RunQueuedFiring({
            id: crowded.id,
          })
          const released = yield* runWhen(run, (it) => it.status === "running")
          assert.isTrue(released.launchedBy._tag === "Rule" && released.launchedBy.released)
          // Nor does a run I released count among those launched alone.
          yield* setGuardrails({ atOnce: 2 })
          const second = yield* firingOf(yield* ping({ kind: "acme.issue", id: "9" }))
          assert.strictEqual(second.status, "launched")

          // On no target, it cannot be planned alone: it waits for me, saying why.
          yield* setGuardrails({})
          yield* rules.save("acme", rule({ id: "r-2", on: ["custom.nowhere"] }))
          const nowhere = yield* (yield* Events).dispatch({
            name: "custom.nowhere",
            data: {},
            source: { owner: "acme" },
            trust: "own",
          })
          const waits = yield* firingOf(nowhere.event.id, "r-2")
          assert.strictEqual(waits.status, "queued")
          assert.isNull(waits.run)
          assert.isNotNull(waits.note)
        }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
      ),
  )

  it.live(
    "holds each event to its own conditions, and runs a firing that waits on my go-ahead",
    () =>
      withHome((home, folder) => {
        const kept = told()
        return Effect.gen(function* () {
          yield* registerAcme(() => Effect.void)
          const rules = yield* Rules
          // Two events, the first held to a branch of its own.
          yield* rules.save(
            "acme",
            rule({
              on: ["custom.ping", "custom.pong"],
              whereOn: { "custom.ping": { branch: "main" } },
              mode: "queue",
            }),
          )
          const off = yield* ping(ISSUE_7, { branch: "feature" })
          const on = yield* ping(ISSUE_7, { branch: "main" })
          const waits = yield* firingOf(on)
          assert.strictEqual(waits.status, "queued")
          const pong = yield* (yield* Events).dispatch({
            name: "custom.pong",
            data: { branch: "feature" },
            source: { owner: "acme" },
            trust: "own",
            entity: ISSUE_8,
          })
          const other = yield* firingOf(pong.event.id)
          assert.strictEqual(other.status, "queued")
          assert.isFalse((yield* rules.firings).some((one) => one.event.id === off))

          // My go-ahead: its rule launches on its event, released by me, attended.
          const client = yield* RpcTest.makeClient(TriggerRpcs)
          const { run } = yield* client.RunQueuedFiring({ id: waits.id })
          const ran = yield* runWhen(run, succeeded)
          assert.deepStrictEqual(ran.launchedBy, {
            _tag: "Rule",
            rule: "acme/r-1",
            event: on,
            approved: true,
            depth: 1,
            released: true,
            name: "Ping",
          })
          assert.isTrue(ran.attended)
          const released = (yield* rules.firings).find((one) => one.id === waits.id)
          assert.strictEqual(released?.status, "launched")
          assert.strictEqual(released?.run, run)
          assert.isTrue(released?.released)
          // Its owner reads it again, launched: it followed it while it waited.
          const followed = yield* rules.follow("acme", waits.settledAt).pipe(
            Stream.filter((one) => one.id === waits.id),
            Stream.runHead,
            Effect.map(Option.getOrThrow),
            Effect.timeout("10 seconds"),
          )
          assert.strictEqual(followed.status, "launched")

          // Twice, or one that is not there: refused, saying why.
          const again = yield* client.RunQueuedFiring({ id: waits.id }).pipe(Effect.flip)
          assert.strictEqual(keyOf(again.message), "core.triggers.release.notWaiting")
          const gone = yield* client.RunQueuedFiring({ id: "acme/r-1@nope" }).pipe(Effect.flip)
          assert.strictEqual(keyOf(gone.message), "core.triggers.release.gone")

          // The notice of the rule: told when each waited, read once none waits any more.
          yield* rules.dismiss("acme", [other.id])
          const read = yield* Effect.gen(function* () {
            for (let i = 0; i < 100 && kept.ended.length === 0; i++)
              yield* Effect.sleep("20 millis")
            return kept.ended
          })
          assert.deepStrictEqual(read, [automationNoticeKey("acme/r-1")])
          assert.deepStrictEqual(
            kept.notices.map((one) => one.key),
            [automationNoticeKey("acme/r-1"), automationNoticeKey("acme/r-1")],
          )
        }).pipe(
          Effect.provide(triggersApp(home, [workspaceAt("api", folder)], kept)),
          Effect.scoped,
        )
      }),
  )

  it.live("holds what a plugin launches alone to the pause and the caps, and says why", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const left = yield* Deferred.make<void>()
        yield* registerAcme(() => Deferred.await(left))
        const engine = yield* TriggerEngine
        const launch = (trigger: string, id: string, plugin = "acme") =>
          triggersFacetOf(engine, plugin).launch({
            trigger,
            subject: TRIAGE,
            targets: [{ kind: "acme.issue", id }],
          })
        const refusalOf = (trigger: string, id: string, plugin?: string) =>
          Effect.map(Effect.flip(launch(trigger, id, plugin)), (refused) => {
            assert.deepStrictEqual(refused.needs, [])
            return keyOf(refused.message)
          })

        yield* setGuardrails({ paused: true })
        assert.strictEqual(yield* refusalOf("nightly", "1"), "core.triggers.note.paused")

        // At once: the runs of the rules and of the triggers count together, mine does not.
        yield* setGuardrails({ atOnce: 2, perRuleDay: 2 })
        const mine = yield* (yield* Launcher).launch(
          yield* requestFor(TRIAGE, [ISSUE_8], [workspaceAt("api", folder)]),
          { _tag: "Me" },
        )
        const first = yield* launch("nightly", "1")
        assert.deepStrictEqual(
          [first.launchedBy, first.attended],
          [{ _tag: "Trigger", trigger: "acme/nightly", approved: false }, false],
        )
        yield* (yield* Rules).save("core", rule())
        const fired = yield* firingOf(yield* ping(ISSUE_7), "r-1", "core")
        assert.strictEqual(fired.status, "launched")
        assert.strictEqual(yield* refusalOf("nightly", "2"), "core.triggers.note.atOnce")
        const held = yield* firingOf(yield* ping({ kind: "acme.issue", id: "9" }), "r-1", "core")
        assert.strictEqual(keyOf(held.note), "core.triggers.note.atOnce")

        // Of the day: each trigger has its own count, as each rule has; a refusal does not count.
        yield* Deferred.succeed(left, undefined)
        for (const id of [mine.id, first.id, fired.run ?? ""]) yield* runWhen(id, succeeded)
        yield* runWhen((yield* launch("nightly", "2")).id, succeeded)
        assert.strictEqual(yield* refusalOf("nightly", "3"), "core.triggers.note.capReached")
        yield* runWhen((yield* launch("weekly", "3")).id, succeeded)
        yield* runWhen((yield* launch("nightly", "3", "other")).id, succeeded)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("holds a plugin's Resume of a run launched alone to the pause and the cap at once", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind)
        // On #8 it goes on until stopped; on any other, it fails, and goes on once resumed.
        yield* catalog.registerActionKind("acme", {
          kind: "acme",
          label: literal("Acme"),
          definitions: Stream.concat(Stream.make([triage]), Stream.never),
          start: (scope) =>
            Object.values(scope.run.targets).some((refs) => refs.some((one) => one.id === "8"))
              ? Effect.never
              : Effect.fail(new RunFailed({ message: literal("Broke.") })),
          resume: () => Effect.void,
        })
        const engine = yield* TriggerEngine
        const launch = (id: string) =>
          triggersFacetOf(engine, "acme").launch({
            trigger: "nightly",
            subject: TRIAGE,
            targets: [{ kind: "acme.issue", id }],
          })
        const failed = (run: Run) => run.status === "failed"
        const refusalOf = (id: string) =>
          Effect.map(Effect.flip(engine.resumeFor(id)), (refused) => keyOf(refused.message))
        const broke = yield* launch("7")
        yield* runWhen(broke.id, failed)
        const mine = yield* (yield* Launcher).launch(
          yield* requestFor(TRIAGE, [ISSUE_7], [workspaceAt("api", folder)]),
          { _tag: "Me" },
        )
        yield* runWhen(mine.id, failed)

        yield* setGuardrails({ paused: true })
        assert.strictEqual(yield* refusalOf(broke.id), "core.triggers.note.paused")
        // A run I launched is no automation's: nothing holds it.
        yield* engine.resumeFor(mine.id)
        yield* runWhen(mine.id, succeeded)

        yield* setGuardrails({ atOnce: 1 })
        yield* launch("8")
        assert.strictEqual(yield* refusalOf(broke.id), "core.triggers.note.atOnce")
        yield* setGuardrails({ atOnce: 2 })
        yield* engine.resumeFor(broke.id)
        yield* runWhen(broke.id, succeeded)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("holds a plugin's Resume of a step of a run launched alone as it holds that run", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const stepped = yield* Deferred.make<string>()
        yield* catalog.registerTargetKind("acme", issueKind)
        // The run a trigger launched launches itself as a step, which fails, then goes on resumed.
        yield* catalog.registerActionKind("acme", {
          kind: "acme",
          label: literal("Acme"),
          definitions: Stream.concat(Stream.make([triage]), Stream.never),
          start: (scope) =>
            scope.run.parent === null
              ? Effect.orDie(
                  scope.children.launch({
                    subject: TRIAGE,
                    targets: [ISSUE_7],
                    inputs: {},
                    place: "parent",
                    step: "again#1",
                  }),
                ).pipe(
                  Effect.flatMap((child) => Deferred.succeed(stepped, child.id)),
                  Effect.andThen(Effect.never),
                )
              : Effect.fail(new RunFailed({ message: literal("Broke.") })),
          resume: () => Effect.void,
        })
        const engine = yield* TriggerEngine
        yield* triggersFacetOf(engine, "acme").launch({
          trigger: "nightly",
          subject: TRIAGE,
          targets: [ISSUE_7],
        })
        const child = yield* Deferred.await(stepped)
        yield* runWhen(child, (run) => run.status === "failed")

        yield* setGuardrails({ paused: true })
        const refused = yield* Effect.flip(engine.resumeFor(child))
        assert.strictEqual(keyOf(refused.message), "core.triggers.note.paused")
        yield* setGuardrails({ paused: false })
        yield* engine.resumeFor(child)
        yield* runWhen(child, succeeded)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("two launches alone at the same moment never both take the last place", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.never)
        yield* setGuardrails({ atOnce: 1 })
        const triggers = triggersFacetOf(yield* TriggerEngine, "acme")
        const both = yield* Effect.all(
          ["1", "2"].map((id) =>
            Effect.result(
              triggers.launch({
                trigger: "nightly",
                subject: TRIAGE,
                targets: [{ kind: "acme.issue", id }],
              }),
            ),
          ),
          { concurrency: "unbounded" },
        )
        assert.deepStrictEqual(both.map((one) => one._tag).sort(), ["Failure", "Success"])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a plugin's rule asks first, whatever mode it gives, and runs on my go-ahead", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const facet = rulesFacetOf(yield* Rules, yield* Preferences, "acme")
        const saved = yield* facet.save(rule())
        assert.deepStrictEqual([saved.owner, saved.mode], ["acme", "queue"])
        const replaced = yield* facet.replace([rule({ id: "r-2" }), rule()])
        assert.deepStrictEqual(
          replaced.map((one) => one.mode),
          ["queue", "queue"],
        )

        const event = yield* ping()
        const waits = yield* firingOf(event)
        assert.strictEqual(waits.status, "queued")
        assert.isNull(waits.run)
        const { run } = yield* (yield* RpcTest.makeClient(TriggerRpcs)).RunQueuedFiring({
          id: waits.id,
        })
        const ran = yield* runWhen(run, succeeded)
        assert.isTrue(ran.attended)
        assert.isTrue(ran.launchedBy._tag === "Rule" && ran.launchedBy.released === true)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("refuses my go-ahead to what a rule I turned off since left waiting", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule({ mode: "queue" }) })
        const waits = yield* firingOf(yield* ping(), "r-1", "core")
        assert.strictEqual(waits.status, "queued")
        yield* client.SaveRule({ rule: rule({ mode: "queue", enabled: false }) })
        const refused = yield* client.RunQueuedFiring({ id: waits.id }).pipe(Effect.flip)
        assert.strictEqual(keyOf(refused.message), "core.triggers.release.ruleOff")
        const still = (yield* (yield* Rules).firings).find((one) => one.id === waits.id)
        assert.deepStrictEqual([still?.status, still?.run], ["queued", null])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a launch that dies leaves the firing waiting for me, saying why, never launching", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule() })
        const fired = yield* firingOf(yield* ping(), "r-1", "core")
        assert.deepStrictEqual(
          [fired.status, fired.run, keyOf(fired.note)],
          ["queued", null, "core.triggers.note.launchFailed"],
        )
        // My go-ahead dies the same: refused with why, and it waits again.
        const refused = yield* client.RunQueuedFiring({ id: fired.id }).pipe(Effect.flip)
        assert.strictEqual(keyOf(refused.message), "core.triggers.note.launchFailed")
        const again = (yield* (yield* Rules).firings).find((one) => one.id === fired.id)
        assert.deepStrictEqual([again?.status, again?.released], ["queued", undefined])
      }).pipe(
        Effect.provide(
          triggersApp(home, [workspaceAt("api", folder)], told(), (real) =>
            Launcher.of({
              ...real,
              launchByRule: () => Effect.die(new Error("the launcher broke")),
            }),
          ),
        ),
        Effect.scoped,
      ),
    ),
  )

  it.live("skips, naming my run, when I launched its action on the target meanwhile", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      // Set once the test has planned it: my launch, made just before the rule's launch.
      let mine: LaunchRequest | undefined
      const launched: Array<string> = []
      return Effect.gen(function* () {
        yield* registerAcme(() => Effect.never)
        mine = yield* requestFor(TRIAGE, [ISSUE_7], workspaces)
        yield* (yield* Rules).save("core", rule())
        const fired = yield* firingOf(yield* ping(), "r-1", "core")
        assert.strictEqual(launched.length, 1)
        assert.deepStrictEqual(
          [fired.status, fired.run, keyOf(fired.note)],
          ["skipped", launched[0], "core.triggers.note.busy"],
        )
      }).pipe(
        Effect.provide(
          triggersApp(home, workspaces, told(), (real) =>
            Launcher.of({
              ...real,
              launchByRule: (rule, firing) =>
                Effect.gen(function* () {
                  if (mine !== undefined) {
                    const run = yield* Effect.orDie(real.launch(mine, { _tag: "Me" }))
                    launched.push(run.id)
                  }
                  return yield* real.launchByRule(rule, firing)
                }),
            }),
          ),
        ),
        Effect.scoped,
      )
    }),
  )

  it.live("keeps my own rules apart: saved, dismissed and deleted as the core's", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const rules = yield* Rules
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        const mine = yield* client.SaveRule({ rule: rule({ mode: "queue" }) })
        assert.strictEqual(mine.owner, "core")
        yield* rules.save("acme", rule({ mode: "queue" }))
        const event = yield* ping()
        const waiting = yield* firingOf(event, "r-1", "core")
        const theirs = yield* firingOf(event, "r-1", "acme")
        assert.deepStrictEqual([waiting.status, theirs.status], ["queued", "queued"])

        // I dismiss what waits for me, mine and the plugin's alike: the page drains both queues.
        yield* client.DismissFirings({ ids: [waiting.id, theirs.id] })
        const after = yield* rules.firings
        assert.strictEqual(after.find((one) => one.id === waiting.id)?.status, "skipped")
        assert.strictEqual(after.find((one) => one.id === theirs.id)?.status, "skipped")
        assert.strictEqual(
          keyOf(after.find((one) => one.id === theirs.id)?.note),
          "core.triggers.note.dismissed",
        )
        // A plugin's dismissal still touches its own only.
        const again = yield* ping()
        const mineAgain = yield* firingOf(again, "r-1", "core")
        yield* rules.dismiss("acme", [mineAgain.id])
        assert.strictEqual(
          (yield* rules.firings).find((one) => one.id === mineAgain.id)?.status,
          "queued",
        )

        // Deleting my rule dismisses what waits for it; the plugin's rule stays.
        const next = yield* ping()
        const left = yield* firingOf(next, "r-1", "core")
        assert.strictEqual(left.status, "queued")
        yield* client.DeleteRule({ id: "r-1" })
        const gone = (yield* rules.firings).find((one) => one.id === left.id)
        assert.strictEqual(gone?.status, "skipped")
        assert.strictEqual(keyOf(gone?.note), "core.triggers.note.dismissed")
        assert.deepStrictEqual(
          (yield* rules.list).map((one) => `${one.owner}/${one.id}`),
          ["acme/r-1"],
        )
        // A rule id that is not one is refused, saying why.
        const wrong = yield* Effect.flip(rules.save("core", rule({ id: "no way" })))
        assert.strictEqual(keyOf(wrong.message), "core.triggers.refused.id")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("keeps a rule's editor when it is a page of Daive, and drops anything else", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const rules = yield* Rules
        const page = "/p/acme/rules/r-1?tab=rule"
        const saved = yield* rules.save("acme", rule({ editor: page }))
        assert.strictEqual(saved.editor, page)
        for (const elsewhere of ["https://example.invalid/r-1", "//example.invalid/r-1", "/a\nb"]) {
          const dropped = yield* rules.save("acme", rule({ editor: elsewhere }))
          assert.notProperty(dropped, "editor")
        }
        const [replaced, other] = yield* rules.replace("acme", [
          rule({ editor: page }),
          rule({ id: "r-2", editor: "javascript:alert(1)" }),
        ])
        assert.strictEqual(replaced?.editor, page)
        assert.notProperty(other, "editor")
        const twice = yield* Effect.flip(rules.replace("acme", [rule(), rule()]))
        assert.strictEqual(keyOf(twice.message), "core.triggers.refused.twice")
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        const view = Option.getOrThrow(yield* Stream.runHead(client.WatchAutomations()))
        assert.deepStrictEqual(
          view.rules.map((one) => [one.id, one.editor ?? null]),
          [
            ["r-1", page],
            ["r-2", null],
          ],
        )
        // Changing only its editor is a change of the rule, not of when it fires.
        const before = (yield* rules.list).find((one) => one.id === "r-1")
        const moved = yield* rules.save("acme", rule({ editor: "/p/acme/rules/r-1" }))
        assert.strictEqual(moved.since, before?.since)
        assert.strictEqual(moved.editor, "/p/acme/rules/r-1")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
})
