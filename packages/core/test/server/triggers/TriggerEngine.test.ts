import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  aloneSightOf,
  DEFAULT_AUTOMATIONS,
  type EntityRef,
  type EventScope,
  type Firing,
  type LaunchRequest,
  literal,
  type NewNotification,
  type RuleSpec,
  type Subject,
  seenOf,
  TriggerRpcs,
  type Workspace,
} from "@daive/sdk/contracts"
import { type ActionKind, RunFailed, type TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import {
  Deferred,
  Effect,
  Exit,
  Layer,
  Option,
  Schedule,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { RpcTest } from "effect/rpc"
import { ActionsNowLive } from "../../../src/server/app/ActionsNowLive.ts"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import {
  ActionsNow,
  AUTOMATION_CHANGED_KIND,
  AutomationNotices,
  automationNoticeKey,
  changedNoticeKey,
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
import {
  fire,
  launch as launched,
  requestFor,
  runOf,
  runsApp,
  waitStatus,
  withHome,
  workspaceAt,
} from "../runs/runsKit.ts"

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

/** A rule that launches `triage` on `custom.ping`: it asks first until I let it start alone. */
const rule = (patch: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "r-1",
  name: "Ping",
  enabled: true,
  on: ["custom.ping"],
  where: {},
  subject: TRIAGE,
  inputs: {},
  ...patch,
})

/** The action `subject` once the catalog has read it: its kind's definitions come in a moment. */
const actionOf = (subject: Subject) =>
  Effect.flatMap(ActionsNow, (actions) =>
    actions.get(subject).pipe(
      Effect.flatMap((found) =>
        found === null ? Effect.fail("not yet" as const) : Effect.succeed(found),
      ),
      Effect.retry({ schedule: Schedule.spaced("10 millis"), times: 300 }),
      Effect.orDie,
    ),
  )

/** What I see of the rule `id` of `owner` now: the fingerprint `AllowAlone` takes. */
const seenNow = (owner: string, id = "r-1") =>
  Effect.gen(function* () {
    const saved = (yield* (yield* Rules).list).find((one) => one.owner === owner && one.id === id)
    if (saved === undefined) return yield* Effect.die(new Error(`no rule ${owner}/${id}`))
    const sight = aloneSightOf(saved, yield* actionOf(saved.subject))
    if (sight === null) return yield* Effect.die(new Error("no sight"))
    return seenOf(sight)
  })

/** Saves `spec` for `owner`, then lets it start alone, as I would on what I see. */
const saveAlone = (owner: string, spec: RuleSpec) =>
  Effect.gen(function* () {
    const rules = yield* Rules
    yield* rules.save(owner, spec)
    yield* rules.allow(owner, spec.id, yield* seenNow(owner, spec.id))
    return (yield* rules.list).find((one) => one.owner === owner && one.id === spec.id)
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

/** What came of `event` for the rule `id` of `owner`, once it settled. */
const firingOf = (event: string, id = "r-1", owner = "acme") =>
  Effect.flatMap(Rules, (rules) => fire(rules.firingsChanges, event, id, owner))

/** The run `id` once it succeeded. */
const succeeded = (id: string | null) => waitStatus(id ?? "", "succeeded")

const setGuardrails = (patch: Partial<typeof DEFAULT_AUTOMATIONS>) =>
  Effect.flatMap(Preferences, (preferences) =>
    preferences.set({ automations: { ...DEFAULT_AUTOMATIONS, ...patch } }),
  )

/**
 * What the triggers told: the notices sent, the keys of the waiting ones read since, and those of
 * the notices that a rule no longer starts alone read since.
 */
interface Told {
  readonly notices: Array<NewNotification>
  readonly ended: Array<string>
  readonly changedEnded: Array<string>
}

const told = (): Told => ({ notices: [], ended: [], changedEnded: [] })

const RecordedAutomationNotices = (kept: Told) =>
  Layer.succeed(
    AutomationNotices,
    AutomationNotices.of({
      notify: (notice) => Effect.sync(() => void kept.notices.push(notice)),
      ended: (key, kind) =>
        Effect.sync(
          () => void (kind === AUTOMATION_CHANGED_KIND ? kept.changedEnded : kept.ended).push(key),
        ),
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
    Layer.provideMerge(Layer.merge(RecordedAutomationNotices(kept), ActionsNowLive)),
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

/** Where the rule `id` of `owner` stands, once `when` holds of it. */
const standingOf = (owner: string, id: string, when: (standing: string) => boolean) =>
  Effect.flatMap(Rules, (rules) =>
    rules.view.pipe(
      Stream.map((view) => view.rules.find((one) => one.owner === owner && one.id === id)),
      Stream.filter((one) => one !== undefined && when(one.standing)),
      Stream.runHead,
      Effect.map((found) => Option.getOrThrow(found)),
      Effect.timeout("5 seconds"),
    ),
  )

describe("my yes to a rule starting alone", () => {
  it.live(
    "holds for what I saw: changed, it asks again and tells me; undone, it starts alone",
    () =>
      withHome((home, folder) => {
        const kept = told()
        return Effect.gen(function* () {
          // The action `beta`, whose definition a teammate edits (its digest).
          const beta: ActionDef = { ...triage, name: "beta", digest: "v1" }
          const definitions = yield* SubscriptionRef.make<ReadonlyArray<ActionDef>>([beta])
          const catalog = yield* Catalog
          yield* catalog.registerTargetKind("acme", issueKind)
          yield* catalog.registerActionKind("acme", {
            kind: "acme",
            label: literal("Acme"),
            definitions: SubscriptionRef.changes(definitions),
            start: () => Effect.void,
          })
          const spec = rule({ subject: { kind: "acme", name: "beta" } })
          const client = yield* RpcTest.makeClient(TriggerRpcs)

          // What I saw no longer what it is: refused, nothing saved nor allowed.
          const stale = yield* client
            .SaveRule({ rule: spec, alone: { seen: "not what it is" } })
            .pipe(Effect.flip)
          assert.strictEqual(keyOf(stale.message), "core.triggers.refused.seenChanged")
          assert.deepStrictEqual(yield* (yield* Rules).list, [])
          // Saved and allowed in one go, on what I see.
          yield* client.SaveRule({ rule: spec, alone: null })
          const seen = yield* seenNow("core")
          const saved = yield* client.SaveRule({ rule: spec, alone: { seen } })
          assert.isNotNull(saved.allowed?.saw)
          yield* standingOf("core", "r-1", (one) => one === "alone")
          const first = yield* firingOf(yield* ping(), "r-1", "core")
          assert.deepStrictEqual([first.outcome, first.mode], ["started", "alone"])

          // A teammate edits the action: it asks me again, and I am told at once.
          yield* SubscriptionRef.set(definitions, [{ ...beta, digest: "v2" }])
          const changed = yield* standingOf("core", "r-1", (one) => one === "changed")
          assert.isNotNull(changed?.sight)
          const held = yield* firingOf(yield* ping(ISSUE_8), "r-1", "core")
          assert.deepStrictEqual(
            [held.outcome, held.mode, keyOf(held.note)],
            ["held", "ask", "core.triggers.note.changed"],
          )
          const notice = kept.notices.find((one) => one.kind === AUTOMATION_CHANGED_KIND)
          assert.deepStrictEqual(
            [notice?.key, notice?.href, keyOf(notice?.title)],
            [
              changedNoticeKey("core/r-1"),
              "/automations?rule=core%2Fr-1",
              "core.notifications.notice.changed.title",
            ],
          )
          // My yes of then is refused on what I saw then.
          const old = yield* client
            .AllowAlone({ owner: "core", rule: "r-1", seen })
            .pipe(Effect.flip)
          assert.strictEqual(keyOf(old.message), "core.triggers.refused.seenChanged")

          // Undone: my yes holds again, without anything from me, and the notice is read.
          yield* SubscriptionRef.set(definitions, [beta])
          yield* standingOf("core", "r-1", (one) => one === "alone")
          for (let i = 0; i < 100 && kept.changedEnded.length === 0; i++) {
            yield* Effect.sleep("20 millis")
          }
          assert.include(kept.changedEnded, changedNoticeKey("core/r-1"))
          const again = yield* firingOf(yield* ping({ kind: "acme.issue", id: "9" }), "r-1", "core")
          assert.strictEqual(again.outcome, "started")

          // "Asks me first": what fires next waits, with no note.
          yield* client.AskFirst({ owner: "core", rule: "r-1" })
          const asks = yield* firingOf(yield* ping({ kind: "acme.issue", id: "10" }), "r-1", "core")
          assert.deepStrictEqual([asks.outcome, asks.note], ["held", null])
          const gone = yield* client.AskFirst({ owner: "core", rule: "nope" }).pipe(Effect.flip)
          assert.strictEqual(keyOf(gone.message), "core.triggers.release.ruleGone")
        }).pipe(
          Effect.provide(triggersApp(home, [workspaceAt("api", folder)], kept)),
          Effect.scoped,
        )
      }),
  )

  it.live("of an older home, in auto, still starts alone, and adopts what it sees then", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        // `rules.json` of version 1: a rule of mine in `auto`, one of a plugin's that said it too.
        const v1 = (owner: string) => ({
          ...rule(),
          mode: "auto",
          owner,
          since: 0,
          createdAt: 0,
          updatedAt: 5,
        })
        writeFileSync(
          join(home, RULES_FILE_NAME),
          JSON.stringify({ version: 1, rules: [v1("core"), v1("acme")], readUpTo: null }),
        )
        yield* Effect.gen(function* () {
          yield* registerAcme(() => Effect.void)
          const rules = yield* Rules
          const [mine, theirs] = yield* rules.list
          assert.deepStrictEqual(mine?.allowed, { at: 5, saw: null })
          assert.isNull(theirs?.allowed)
          yield* actionOf(TRIAGE)
          const event = yield* ping()
          const fired = yield* firingOf(event, "r-1", "core")
          assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
          assert.strictEqual((yield* firingOf(event)).outcome, "held")
          // What it saw at that first start is now what I saw.
          const adopted = (yield* rules.list).find((one) => one.owner === "core")
          assert.strictEqual(adopted?.allowed?.at, 5)
          assert.deepStrictEqual(adopted?.allowed?.saw?.subject, TRIAGE)
        }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped)
        const file = JSON.parse(readFileSync(join(home, RULES_FILE_NAME), "utf8"))
        assert.strictEqual(file.version, 2)
      }),
    ),
  )

  it.live("waits, saying so, while its action is not known to Daive", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        // The kind is there, then its plugin goes.
        const scope = yield* Scope.make()
        yield* registerAcme(() => Effect.void).pipe(Scope.provide(scope))
        yield* saveAlone("acme", rule())
        yield* Scope.close(scope, Exit.void)
        yield* standingOf("acme", "r-1", (one) => one === "unknown")
        const fired = yield* firingOf(yield* ping())
        assert.deepStrictEqual(
          [fired.outcome, keyOf(fired.note)],
          ["held", "core.triggers.note.actionUnknown"],
        )
        // Nothing to allow while it is not known.
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        const refused = yield* client
          .AllowAlone({ owner: "acme", rule: "r-1", seen: "anything" })
          .pipe(Effect.flip)
        assert.strictEqual(keyOf(refused.message), "core.triggers.refused.actionUnknown")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
})

describe("the firing engine", () => {
  it.live("fires a rule on its event alone, as a rule I saved; one that asks first waits", () =>
    withHome((home, folder) => {
      const kept = told()
      return Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const rules = yield* Rules
        // Alone: a rule I let start alone.
        const saved = yield* saveAlone("core", rule())
        assert.strictEqual(saved?.owner, "core")
        yield* rules.save("acme", rule({ id: "r-2", where: { branch: "main" } }))
        yield* rules.save("acme", rule({ id: "r-3" }))
        yield* rules.save("acme", rule({ id: "r-4", enabled: false }))

        const event = yield* ping(ISSUE_7, { branch: "feature" })
        const fired = yield* firingOf(event, "r-1", "core")
        assert.strictEqual(fired.outcome, "started")
        assert.deepStrictEqual(fired.target, ISSUE_7)
        assert.strictEqual(fired.depth, 1)
        const run = yield* succeeded(fired.run)
        // Alone: the rule behind it, not released by me.
        assert.deepStrictEqual(run.launchedBy, {
          _tag: "Rule",
          rule: "core/r-1",
          event,
          depth: 1,
          name: "Ping",
        })
        assert.strictEqual(run.grant.behind, "rule")
        assert.deepStrictEqual(
          run.targets.target?.map((one) => one.id),
          ["7"],
        )
        // Asking first, it waits for my go-ahead, launches nothing, and tells me once.
        const queued = yield* firingOf(event, "r-3")
        assert.strictEqual(queued.outcome, "held")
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
        yield* rules.save("acme", rule())
        const own = yield* ping(ISSUE_7, {}, { byDaive: true })
        const after = yield* ping()
        // Read in order: once the last one fired, the others were read.
        assert.strictEqual((yield* firingOf(after)).outcome, "held")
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
          yield* saveAlone("acme", rule())
          const event = yield* ping()
          const fired = yield* firingOf(event)
          yield* succeeded(fired.run)
          return { event, fired }
        }).pipe(Effect.provide(triggersApp(home, workspaces)), Effect.scoped)

        // Read again from the start, and a launch a stop cut, as the files hold them.
        const rulesPath = join(home, RULES_FILE_NAME)
        const held = JSON.parse(readFileSync(rulesPath, "utf8"))
        writeFileSync(rulesPath, JSON.stringify({ ...held, readUpTo: { at: 0, id: "" } }))
        const firingsPath = join(home, FIRINGS_FILE_NAME)
        const fired = JSON.parse(readFileSync(firingsPath, "utf8"))
        const kept = fired.firings.find((one: Firing) => one.id === first.fired.id)
        const cut = {
          ...kept,
          id: "acme/r-1@cut",
          event: { ...kept.event, id: "cut" },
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
          assert.strictEqual(recovered.outcome, "held")
          assert.strictEqual(keyOf(recovered.note), "core.triggers.note.interrupted")
          // Its run was made: launched, never offered to run a second time.
          const made = yield* firingOf(first.event)
          assert.strictEqual(made.outcome, "started")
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
          yield* saveAlone("acme", rule())

          yield* setGuardrails({ paused: true })
          const paused = yield* firingOf(yield* ping())
          assert.strictEqual(paused.outcome, "held")
          assert.strictEqual(keyOf(paused.note), "core.triggers.note.paused")

          yield* setGuardrails({ perRuleDay: 1 })
          const once = yield* firingOf(yield* ping())
          assert.strictEqual(once.outcome, "started")
          yield* succeeded(once.run)
          const twice = yield* firingOf(yield* ping())
          assert.strictEqual(twice.outcome, "held")
          assert.strictEqual(keyOf(twice.note), "core.triggers.note.capReached")

          yield* setGuardrails({ perRun: 1 })
          const inRun = yield* firingOf(yield* ping(ISSUE_7, {}, { run: "r-x", root: "r-x" }))
          assert.strictEqual(inRun.outcome, "started")
          assert.strictEqual(inRun.root, "r-x")
          yield* succeeded(inRun.run)
          const againInRun = yield* firingOf(yield* ping(ISSUE_7, {}, { run: "r-x", root: "r-x" }))
          assert.strictEqual(againInRun.outcome, "skipped")
          assert.strictEqual(keyOf(againInRun.note), "core.triggers.note.perRun")

          yield* setGuardrails({ depth: 3 })
          const deep = yield* firingOf(yield* ping(ISSUE_7, {}, { depth: 3 }))
          assert.strictEqual(deep.outcome, "skipped")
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
          yield* saveAlone("acme", rule())
          const first = yield* firingOf(yield* ping())
          assert.strictEqual(first.outcome, "started")
          yield* waitStatus(first.run ?? "", "running")
          const busy = yield* firingOf(yield* ping())
          assert.strictEqual(busy.outcome, "skipped")
          assert.strictEqual(busy.run, first.run)
          assert.strictEqual(keyOf(busy.note), "core.triggers.note.busy")

          // One run launched alone is under way: with a cap of one, the next waits for me.
          yield* setGuardrails({ atOnce: 1 })
          const crowded = yield* firingOf(yield* ping(ISSUE_8))
          assert.strictEqual(crowded.outcome, "held")
          assert.strictEqual(keyOf(crowded.note), "core.triggers.note.atOnce")
          // My go-ahead is not held by it.
          const { run } = yield* (yield* RpcTest.makeClient(TriggerRpcs)).RunQueuedFiring({
            id: crowded.id,
          })
          const released = yield* waitStatus(run, "running")
          assert.isTrue(released.launchedBy._tag === "Rule" && released.launchedBy.released)
          // Nor does a run I released count among those launched alone.
          yield* setGuardrails({ atOnce: 2 })
          const second = yield* firingOf(yield* ping({ kind: "acme.issue", id: "9" }))
          assert.strictEqual(second.outcome, "started")

          // On no target, it cannot be planned alone: it waits for me, saying why.
          yield* setGuardrails({})
          yield* saveAlone("acme", rule({ id: "r-2", on: ["custom.nowhere"] }))
          const nowhere = yield* (yield* Events).dispatch({
            name: "custom.nowhere",
            data: {},
            source: { owner: "acme" },
            trust: "own",
          })
          const waits = yield* firingOf(nowhere.event.id, "r-2")
          assert.strictEqual(waits.outcome, "held")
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
            }),
          )
          const off = yield* ping(ISSUE_7, { branch: "feature" })
          const on = yield* ping(ISSUE_7, { branch: "main" })
          const waits = yield* firingOf(on)
          assert.strictEqual(waits.outcome, "held")
          const pong = yield* (yield* Events).dispatch({
            name: "custom.pong",
            data: { branch: "feature" },
            source: { owner: "acme" },
            trust: "own",
            entity: ISSUE_8,
          })
          const other = yield* firingOf(pong.event.id)
          assert.strictEqual(other.outcome, "held")
          assert.isFalse((yield* rules.firings).some((one) => one.event.id === off))

          // My go-ahead: its rule launches on its event, released by me, mine.
          const client = yield* RpcTest.makeClient(TriggerRpcs)
          const { run } = yield* client.RunQueuedFiring({ id: waits.id })
          const ran = yield* succeeded(run)
          assert.deepStrictEqual(ran.launchedBy, {
            _tag: "Rule",
            rule: "acme/r-1",
            event: on,
            depth: 1,
            released: true,
            name: "Ping",
          })
          assert.deepStrictEqual([ran.grant.behind, ran.grant.gesture], ["me", true])
          const released = yield* firingOf(on)
          assert.strictEqual(released.outcome, "started")
          assert.strictEqual(released.run, run)
          assert.isTrue(released.released)
          // Its owner reads it again, launched: it followed it while it waited.
          const followed = yield* fire(
            rules.follow("acme", waits.settledAt).pipe(Stream.map((one) => [one])),
            on,
          )
          assert.strictEqual(followed.outcome, "started")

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
          launched(
            triggersFacetOf(engine, plugin).launch({
              trigger,
              subject: TRIAGE,
              targets: [{ kind: "acme.issue", id }],
            }),
          )
        /** What came of the launch, and why when it did not start. */
        const outcomeOf = (trigger: string, id: string, plugin?: string) =>
          Effect.map(launch(trigger, id, plugin), (one) => {
            assert.deepStrictEqual(one.needs, [])
            return [one.outcome, keyOf(one.message)]
          })
        const startedOf = (trigger: string, id: string, plugin?: string) =>
          Effect.map(launch(trigger, id, plugin), runOf)

        yield* setGuardrails({ paused: true })
        assert.deepStrictEqual(yield* outcomeOf("nightly", "1"), [
          "refused",
          "core.triggers.note.paused",
        ])

        // At once: the runs of the rules and of the triggers count together, mine does not.
        yield* setGuardrails({ atOnce: 2, perRuleDay: 2 })
        const mine = yield* (yield* Launcher).launch(
          yield* requestFor(TRIAGE, [ISSUE_8], [workspaceAt("api", folder)]),
          { _tag: "Me" },
        )
        const first = yield* startedOf("nightly", "1")
        assert.deepStrictEqual(
          [first.launchedBy, first.grant.behind],
          [{ _tag: "Trigger", trigger: "acme/nightly" }, "nobody"],
        )
        yield* saveAlone("core", rule())
        const fired = yield* firingOf(yield* ping(ISSUE_7), "r-1", "core")
        assert.strictEqual(fired.outcome, "started")
        assert.deepStrictEqual(yield* outcomeOf("nightly", "2"), [
          "refused",
          "core.triggers.note.atOnce",
        ])
        const held = yield* firingOf(yield* ping({ kind: "acme.issue", id: "9" }), "r-1", "core")
        assert.strictEqual(keyOf(held.note), "core.triggers.note.atOnce")

        // Of the day: each trigger has its own count, as each rule has; a refusal does not count.
        yield* Deferred.succeed(left, undefined)
        for (const id of [mine.id, first.id, fired.run]) yield* succeeded(id)
        yield* succeeded((yield* startedOf("nightly", "2")).id)
        assert.deepStrictEqual(yield* outcomeOf("nightly", "3"), [
          "refused",
          "core.triggers.note.capReached",
        ])
        yield* succeeded((yield* startedOf("weekly", "3")).id)
        yield* succeeded((yield* startedOf("nightly", "3", "other")).id)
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
        // A plugin's Resume stays refused past the pause and the cap at once: nothing queues it.
        const refusalOf = (id: string) =>
          Effect.map(Effect.flip(engine.resumeFor(id)), (refused) => keyOf(refused.message))
        const broke = yield* launch("7")
        yield* waitStatus(broke.id, "failed")
        const mine = yield* (yield* Launcher).launch(
          yield* requestFor(TRIAGE, [ISSUE_7], [workspaceAt("api", folder)]),
          { _tag: "Me" },
        )
        yield* waitStatus(mine.id, "failed")

        yield* setGuardrails({ paused: true })
        assert.strictEqual(yield* refusalOf(broke.id), "core.triggers.note.paused")
        // A run I launched is no automation's: nothing holds it.
        yield* engine.resumeFor(mine.id)
        yield* succeeded(mine.id)

        yield* setGuardrails({ atOnce: 1 })
        yield* launch("8")
        assert.strictEqual(yield* refusalOf(broke.id), "core.triggers.note.atOnce")
        yield* setGuardrails({ atOnce: 2 })
        yield* engine.resumeFor(broke.id)
        yield* succeeded(broke.id)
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
        yield* waitStatus(child, "failed")

        yield* setGuardrails({ paused: true })
        const refused = yield* Effect.flip(engine.resumeFor(child))
        assert.strictEqual(keyOf(refused.message), "core.triggers.note.paused")
        yield* setGuardrails({ paused: false })
        yield* engine.resumeFor(child)
        yield* succeeded(child)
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
            launched(
              triggers.launch({
                trigger: "nightly",
                subject: TRIAGE,
                targets: [{ kind: "acme.issue", id }],
              }),
            ),
          ),
          { concurrency: "unbounded" },
        )
        assert.deepStrictEqual(both.map((one) => one.outcome).sort(), ["refused", "started"])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a plugin's rule asks first, never gives itself my yes, and runs on my go-ahead", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const facet = rulesFacetOf(yield* Rules, yield* Preferences, "acme")
        const allowed = { at: 1, saw: null }
        // A yes slipped in what it saves is never kept, by `save` nor by `replace`.
        const saved = yield* facet.save({ ...rule(), allowed } as RuleSpec)
        assert.deepStrictEqual([saved.owner, saved.allowed], ["acme", null])
        const replaced = yield* facet.replace([
          { ...rule({ id: "r-2" }), allowed } as RuleSpec,
          rule(),
        ])
        assert.deepStrictEqual(
          replaced.map((one) => one.allowed),
          [null, null],
        )

        const event = yield* ping()
        const waits = yield* firingOf(event)
        assert.strictEqual(waits.outcome, "held")
        assert.isNull(waits.run)
        const { run } = yield* (yield* RpcTest.makeClient(TriggerRpcs)).RunQueuedFiring({
          id: waits.id,
        })
        const ran = yield* succeeded(run)
        assert.strictEqual(ran.grant.behind, "me")
        assert.isTrue(ran.launchedBy._tag === "Rule" && ran.launchedBy.released === true)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("refuses my go-ahead to what a rule I turned off since left waiting", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule(), alone: null })
        const event = yield* ping()
        const waits = yield* firingOf(event, "r-1", "core")
        assert.strictEqual(waits.outcome, "held")
        yield* client.SaveRule({ rule: rule({ enabled: false }) })
        const refused = yield* client.RunQueuedFiring({ id: waits.id }).pipe(Effect.flip)
        assert.strictEqual(keyOf(refused.message), "core.triggers.release.ruleOff")
        const still = yield* firingOf(event, "r-1", "core")
        assert.deepStrictEqual([still.outcome, still.run], ["held", null])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a launch that dies leaves the firing waiting for me, saying why, never launching", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule(), alone: null })
        yield* client.AllowAlone({ owner: "core", rule: "r-1", seen: yield* seenNow("core") })
        const event = yield* ping()
        const fired = yield* firingOf(event, "r-1", "core")
        assert.deepStrictEqual(
          [fired.outcome, fired.run, keyOf(fired.note)],
          ["held", null, "core.triggers.note.launchFailed"],
        )
        // My go-ahead dies the same: refused with why, and it waits again.
        const refused = yield* client.RunQueuedFiring({ id: fired.id }).pipe(Effect.flip)
        assert.strictEqual(keyOf(refused.message), "core.triggers.note.launchFailed")
        const again = yield* firingOf(event, "r-1", "core")
        assert.deepStrictEqual([again.outcome, again.released], ["held", false])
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
      const mineLaunched: Array<string> = []
      return Effect.gen(function* () {
        yield* registerAcme(() => Effect.never)
        mine = yield* requestFor(TRIAGE, [ISSUE_7], workspaces)
        yield* saveAlone("core", rule())
        const fired = yield* firingOf(yield* ping(), "r-1", "core")
        assert.strictEqual(mineLaunched.length, 1)
        assert.deepStrictEqual(
          [fired.outcome, fired.run, keyOf(fired.note)],
          ["skipped", mineLaunched[0], "core.triggers.note.busy"],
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
                    mineLaunched.push(run.id)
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
        const mine = yield* client.SaveRule({ rule: rule(), alone: null })
        assert.strictEqual(mine.owner, "core")
        yield* rules.save("acme", rule())
        const event = yield* ping()
        const waiting = yield* firingOf(event, "r-1", "core")
        const theirs = yield* firingOf(event, "r-1", "acme")
        assert.deepStrictEqual([waiting.outcome, theirs.outcome], ["held", "held"])

        // I dismiss what waits for me, mine and the plugin's alike: the page drains both queues.
        yield* client.DismissFirings({ ids: [waiting.id, theirs.id] })
        assert.strictEqual((yield* firingOf(event, "r-1", "core")).outcome, "skipped")
        const dismissed = yield* firingOf(event, "r-1", "acme")
        assert.strictEqual(dismissed.outcome, "skipped")
        assert.strictEqual(keyOf(dismissed.note), "core.triggers.note.dismissed")
        // A plugin's dismissal still touches its own only.
        const again = yield* ping()
        const mineAgain = yield* firingOf(again, "r-1", "core")
        yield* rules.dismiss("acme", [mineAgain.id])
        assert.strictEqual((yield* firingOf(again, "r-1", "core")).outcome, "held")

        // Deleting my rule dismisses what waits for it; the plugin's rule stays.
        const next = yield* ping()
        const left = yield* firingOf(next, "r-1", "core")
        assert.strictEqual(left.outcome, "held")
        yield* client.DeleteRule({ id: "r-1" })
        const gone = yield* firingOf(next, "r-1", "core")
        assert.strictEqual(gone.outcome, "skipped")
        assert.strictEqual(keyOf(gone.note), "core.triggers.note.dismissed")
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
