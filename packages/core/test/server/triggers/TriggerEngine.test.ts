import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  aloneSightOf,
  DEFAULT_AUTOMATIONS,
  DEFAULT_LATE,
  type EntityRef,
  type EventScope,
  type Firing,
  firingIdOf,
  type LaunchRequest,
  literal,
  type NewNotification,
  type RuleSpec,
  type Subject,
  seenOf,
  TriggerRpcs,
  WORKSPACE_KIND,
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
import { AloneStillHolder, FillAloneStill } from "../../../src/server/app/AloneStillLive.ts"
import { dueEventOf } from "../../../src/server/app/ScheduleAlarmsLive.ts"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { Launcher, Runs, ruleRunIdOf, runNoticeKey } from "../../../src/server/runs/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import {
  ActionsNow,
  AUTOMATION_CHANGED_KIND,
  AUTOMATION_DRY_RUNS_KIND,
  AUTOMATION_FELL_BACK_KIND,
  AutomationNotices,
  changedNoticeKey,
  dryRunsNoticeKey,
  FIRINGS_FILE_NAME,
  fellBackNoticeKey,
  RULES_FILE_NAME,
  RuleOwners,
  Rules,
  rulesFacetOf,
  TriggerEngine,
  TriggerHandlers,
  TriggersLive,
  triggersFacetOf,
} from "../../../src/server/triggers/index.ts"
import { eventually, keyOf } from "../../helpers.ts"
import {
  approve,
  fire,
  heldNow,
  launch as launched,
  requestFor,
  runOf,
  runsApp,
  type Seen,
  seen as seenByRuns,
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
 * What the triggers told: the notices sent, the keys of the other ones read since, and those of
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
  alone = new AloneStillHolder(),
  runsKept: Seen = seenByRuns(),
  here: (owner: string) => boolean = () => true,
) =>
  TriggerHandlers.pipe(
    // What a rule launched alone is judged again as it leaves the queue, as the app wires it.
    Layer.provideMerge(FillAloneStill(alone)),
    Layer.provideMerge(TriggersLive),
    Layer.provideMerge(
      Layer.mergeAll(
        RecordedAutomationNotices(kept),
        ActionsNowLive,
        Layer.succeed(
          RuleOwners,
          RuleOwners.of({ here: (owner) => Effect.sync(() => here(owner)) }),
        ),
      ),
    ),
    // The launcher the engine is given: the real one, or one the test changes.
    Layer.provideMerge(
      Layer.effect(
        Launcher,
        Effect.gen(function* () {
          return launcher(yield* Launcher)
        }),
      ),
    ),
    Layer.provideMerge(runsApp(home, workspaces, "at once", runsKept, alone)),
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

          // "Asks me first": what fires next waits for my go-ahead, saying the rule asks first.
          yield* client.AskFirst({ owner: "core", rule: "r-1" })
          const asks = yield* firingOf(yield* ping({ kind: "acme.issue", id: "10" }), "r-1", "core")
          assert.deepStrictEqual(
            [asks.outcome, asks.mode, keyOf(asks.note)],
            ["held", "ask", "core.triggers.note.asks"],
          )
          const gone = yield* client.AskFirst({ owner: "core", rule: "nope" }).pipe(Effect.flip)
          assert.strictEqual(keyOf(gone.message), "core.triggers.release.ruleGone")
        }).pipe(
          Effect.provide(triggersApp(home, [workspaceAt("api", folder)], kept)),
          Effect.scoped,
        )
      }),
  )

  it.live(
    "is judged again as its run leaves the queue: asked first or changed meanwhile, it waits for me",
    () =>
      withHome((home, folder) =>
        Effect.gen(function* () {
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
          const rules = yield* Rules
          const runs = yield* Runs
          const waitsForMe = (id: string | null) =>
            eventually(runs.get(id ?? ""), (run) => run.hold?.approval === true)

          // Fired alone while automations are paused: its run waits in the queue, alone.
          yield* saveAlone("acme", spec)
          yield* setGuardrails({ paused: true })
          const held = yield* firingOf(yield* ping())
          assert.deepStrictEqual([held.outcome, held.mode], ["held", "alone"])
          // "Asks me first" meanwhile: the pause over, it does not leave alone, it waits for me.
          yield* rules.askFirst("acme", "r-1")
          yield* setGuardrails({ paused: false })
          const asked = yield* waitsForMe(held.run)
          assert.deepStrictEqual(
            [asked.status, asked.hold?.approval, keyOf(asked.hold?.note)],
            ["queued", true, "core.triggers.note.asks"],
          )
          // My go-ahead: it leaves, mine.
          assert.deepStrictEqual(yield* approve(held.run ?? ""), [])
          yield* succeeded(held.run)

          // Allowed again, fired while paused, then its action changes: it waits for me too.
          yield* saveAlone("acme", spec)
          yield* setGuardrails({ paused: true })
          const second = yield* firingOf(yield* ping(ISSUE_8))
          assert.deepStrictEqual([second.outcome, second.mode], ["held", "alone"])
          yield* SubscriptionRef.set(definitions, [{ ...beta, digest: "v2" }])
          yield* standingOf("acme", "r-1", (one) => one === "changed")
          yield* setGuardrails({ paused: false })
          const changed = yield* waitsForMe(second.run)
          assert.deepStrictEqual(
            [changed.status, keyOf(changed.hold?.note)],
            ["queued", "core.triggers.note.changed"],
          )
        }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
      ),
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

  it.live("is skipped, saying so, while its action is not known to Daive", () =>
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
          [fired.outcome, fired.run, keyOf(fired.note)],
          ["skipped", null, "core.triggers.note.actionUnknown"],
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

  it.live("waits at a restart for its plugin to load, instead of skipping what happened", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const workspaces = [workspaceAt("api", folder)]
        yield* Effect.gen(function* () {
          yield* registerAcme(() => Effect.void)
          yield* saveAlone("acme", rule())
          yield* (yield* Rules).save("acme", rule({ id: "r-2" }))
        }).pipe(Effect.provide(triggersApp(home, workspaces)), Effect.scoped)

        // Restarted: the event is read before the plugin registers its kind.
        yield* Effect.gen(function* () {
          const event = yield* ping()
          yield* Effect.sleep("300 millis")
          assert.isFalse((yield* (yield* Rules).firings).some((one) => one.event.id === event))
          yield* registerAcme(() => Effect.void)
          const alone = yield* firingOf(event)
          assert.deepStrictEqual([alone.outcome, alone.mode], ["started", "alone"])
          yield* succeeded(alone.run)
          const asks = yield* firingOf(event, "r-2")
          assert.deepStrictEqual(
            [asks.outcome, asks.mode, keyOf(asks.note)],
            ["held", "ask", "core.triggers.note.asks"],
          )
        }).pipe(Effect.provide(triggersApp(home, workspaces)), Effect.scoped)
      }),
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
        // Asking first, its run waits in the queue for my go-ahead, saying why; the triggers tell
        // nothing of it themselves (the run's own notice does).
        const queued = yield* firingOf(event, "r-3")
        assert.deepStrictEqual([queued.outcome, queued.mode], ["held", "ask"])
        const waits = yield* (yield* Runs).get(queued.run ?? "")
        assert.deepStrictEqual(
          [waits.status, waits.hold?.approval, keyOf(waits.hold?.note)],
          ["queued", true, "core.triggers.note.asks"],
        )
        assert.strictEqual(waits.grant.behind, "rule")
        yield* Effect.sleep("50 millis")
        assert.deepStrictEqual(kept.notices, [])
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

  it.live("fires once per event, across a restart, and a cut launch is launched again, once", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const workspaces = [workspaceAt("api", folder)]
        const start = registerAcme(() => Effect.void)
        const first = yield* Effect.gen(function* () {
          yield* start
          // An event before the rule: it fires nothing, but a cut launch is kept for it below.
          const early = yield* ping(ISSUE_8)
          yield* saveAlone("acme", rule())
          const event = yield* ping()
          const fired = yield* firingOf(event)
          yield* succeeded(fired.run)
          return { early, event, fired }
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
          id: `acme/r-1@${first.early}`,
          event: { ...kept.event, id: first.early },
          target: ISSUE_8,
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
          // Its run was not made: launched now, alone as it was going to.
          const recovered = yield* firingOf(first.early)
          assert.deepStrictEqual(
            [recovered.outcome, recovered.mode, recovered.run],
            ["started", "alone", ruleRunIdOf("acme/r-1", first.early)],
          )
          yield* succeeded(recovered.run)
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

          // Paused: its run waits in the queue, alone, then starts once the pause is over.
          yield* setGuardrails({ paused: true })
          const paused = yield* firingOf(yield* ping())
          assert.deepStrictEqual(
            [paused.outcome, paused.mode, paused.note],
            ["held", "alone", null],
          )

          // The paused one started alone today too: the second is the last of the day.
          yield* setGuardrails({ perRuleDay: 2 })
          yield* succeeded(paused.run)
          const once = yield* firingOf(yield* ping())
          assert.strictEqual(once.outcome, "started")
          yield* succeeded(once.run)
          // Past the cap of its day, its run waits for my go-ahead, saying why.
          const twice = yield* firingOf(yield* ping())
          assert.deepStrictEqual([twice.outcome, twice.mode], ["held", "ask"])
          assert.strictEqual(keyOf(twice.note), "core.triggers.note.capReached")
          const capped = yield* (yield* Runs).get(twice.run ?? "")
          assert.isTrue(capped.hold?.approval)

          // On another target: the run that waits for me on #7 skips what fires there.
          yield* setGuardrails({ perRun: 1 })
          const inRun = yield* firingOf(yield* ping(ISSUE_8, {}, { run: "r-x", root: "r-x" }))
          assert.strictEqual(inRun.outcome, "started")
          assert.strictEqual(inRun.root, "r-x")
          yield* succeeded(inRun.run)
          const againInRun = yield* firingOf(yield* ping(ISSUE_8, {}, { run: "r-x", root: "r-x" }))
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
    "skips while its action runs on the target, waits in the queue past the places alone, and is skipped when its plan needs me",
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

          // One run launched alone takes a place: with one place for them, the next waits in the
          // queue, alone, with no go-ahead of mine to give.
          yield* setGuardrails({ atOnce: 1 })
          const crowded = yield* firingOf(yield* ping(ISSUE_8))
          assert.deepStrictEqual(
            [crowded.outcome, crowded.mode, crowded.note],
            ["held", "alone", null],
          )
          // A second place: it starts on its own.
          yield* setGuardrails({ atOnce: 2 })
          yield* waitStatus(crowded.run ?? "", "running")
          // A run I launch is no automation's: their places do not hold it.
          const mine = yield* (yield* Launcher).launch(
            yield* requestFor(
              TRIAGE,
              [{ kind: "acme.issue", id: "9" }],
              [workspaceAt("api", folder)],
            ),
            { _tag: "Me" },
          )
          yield* waitStatus(mine.id, "running")

          // On no target, it cannot be planned alone: skipped, saying why.
          yield* setGuardrails({})
          yield* saveAlone("acme", rule({ id: "r-2", on: ["custom.nowhere"] }))
          const nowhere = yield* (yield* Events).dispatch({
            name: "custom.nowhere",
            data: {},
            source: { owner: "acme" },
            trust: "own",
          })
          const waits = yield* firingOf(nowhere.event.id, "r-2")
          assert.strictEqual(waits.outcome, "skipped")
          assert.isNull(waits.run)
          assert.isNotNull(waits.note)
        }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
      ),
  )

  it.live(
    "holds each event to its own conditions, and starts a run that waits on my go-ahead",
    () =>
      withHome((home, folder) =>
        Effect.gen(function* () {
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

          // My go-ahead: its run starts, released by me, mine.
          const run = waits.run ?? ""
          assert.deepStrictEqual(yield* approve(run), [])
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
          assert.deepStrictEqual([released.outcome, released.run], ["started", run])
          // Its owner reads it, launched, its run named.
          const followed = yield* fire(
            rules.follow("acme", null).pipe(Stream.map((one) => [one])),
            on,
          )
          assert.strictEqual(followed.run, run)
          // Twice: it no longer waits for my go-ahead, and comes back as changed.
          assert.deepStrictEqual(yield* approve(run), [run])

          // The plugin withdraws what its rule left in the queue: cancelled, saying why.
          const engine = yield* TriggerEngine
          yield* engine.withdraw("acme", [other.run ?? ""])
          const withdrawn = yield* waitStatus(other.run ?? "", "cancelled")
          assert.strictEqual(keyOf(withdrawn.error), "core.triggers.note.withdrawn")
          // Not a run of its rules in the queue (one that ran, another plugin's): refused, and
          // nothing cancelled.
          const ended = yield* Effect.flip(engine.withdraw("acme", [run]))
          assert.strictEqual(keyOf(ended.message), "core.triggers.refused.notTheirs")
          const third = yield* firingOf(
            yield* ping({ kind: "acme.issue", id: "9" }, { branch: "main" }),
          )
          const others = yield* Effect.flip(engine.withdraw("other", [third.run ?? ""]))
          assert.strictEqual(keyOf(others.message), "core.triggers.refused.notTheirs")
          assert.strictEqual((yield* (yield* Runs).get(third.run ?? "")).status, "queued")
        }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
      ),
  )

  it.live(
    "puts what a plugin launches alone in the queue: the pause and the places hold it there",
    () =>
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
          /** Its run, held in the queue: never refused. */
          const heldOf = (trigger: string, id: string, plugin?: string) =>
            Effect.map(launch(trigger, id, plugin), (one) => {
              assert.deepStrictEqual([one.outcome, one.needs, one.message], ["held", [], null])
              return runOf(one)
            })

          // Paused: it waits in the queue, then starts once the pause is over.
          yield* setGuardrails({ paused: true })
          const paused = yield* heldOf("nightly", "1")
          assert.deepStrictEqual(
            [paused.launchedBy, paused.grant.behind, paused.hold?.approval],
            [{ _tag: "Trigger", trigger: "acme/nightly" }, "nobody", false],
          )
          yield* setGuardrails({ atOnce: 2, perRuleDay: 2 })
          yield* waitStatus(paused.id, "running")

          // At once: the runs of the rules and of the triggers count together, mine does not.
          const mine = yield* (yield* Launcher).launch(
            yield* requestFor(TRIAGE, [ISSUE_8], [workspaceAt("api", folder)]),
            { _tag: "Me" },
          )
          yield* waitStatus(mine.id, "running")
          yield* saveAlone("core", rule())
          const fired = yield* firingOf(yield* ping(ISSUE_7), "r-1", "core")
          assert.strictEqual(fired.outcome, "started")
          yield* waitStatus(fired.run ?? "", "running")
          const crowded = yield* heldOf("nightly", "2")
          assert.isFalse(crowded.hold?.approval)
          const ruleHeld = yield* firingOf(
            yield* ping({ kind: "acme.issue", id: "9" }),
            "r-1",
            "core",
          )
          assert.deepStrictEqual([ruleHeld.outcome, ruleHeld.mode], ["held", "alone"])

          // Of the day: each trigger has its own count, as each rule has; past it, its run waits
          // for my go-ahead, saying why.
          const capped = yield* heldOf("nightly", "3")
          assert.deepStrictEqual(
            [capped.hold?.approval, keyOf(capped.hold?.note)],
            [true, "core.triggers.note.capReached"],
          )
          assert.isFalse((yield* heldOf("weekly", "3")).hold?.approval)
          assert.isFalse((yield* heldOf("nightly", "3", "other")).hold?.approval)

          // Once places are free, what waits alone starts on its own.
          yield* Deferred.succeed(left, undefined)
          for (const id of [mine.id, paused.id, fired.run ?? "", crowded.id]) yield* succeeded(id)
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

        // Counted as the queue counts: the places what started alone takes now.
        yield* setGuardrails({ atOnce: 1 })
        yield* waitStatus((yield* launch("8")).id, "running")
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
            triggers.launch({
              trigger: "nightly",
              subject: TRIAGE,
              targets: [{ kind: "acme.issue", id }],
            }),
          ),
          { concurrency: "unbounded" },
        )
        const runs = yield* Runs
        const statuses = yield* eventually(
          Effect.forEach(both, (one) => Effect.map(runs.get(one.id), (run) => run.status)),
          (now) => now.includes("running"),
        )
        assert.deepStrictEqual([...statuses].sort(), ["queued", "running"])
        const waiting = both[statuses.indexOf("queued")]
        assert.isTrue(yield* heldNow(waiting?.id ?? ""))
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a plugin's rule asks first, never gives itself my yes, and runs on my go-ahead", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const facet = rulesFacetOf(yield* Rules, yield* TriggerEngine, yield* Preferences, "acme")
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
        assert.isNotNull(waits.run)
        assert.deepStrictEqual(yield* approve(waits.run ?? ""), [])
        const ran = yield* succeeded(waits.run)
        assert.strictEqual(ran.grant.behind, "me")
        assert.isTrue(ran.launchedBy._tag === "Rule" && ran.launchedBy.released === true)

        // A rule it no longer has cancels what it left in the queue, saying it was deleted.
        const r2 = yield* firingOf(event, "r-2")
        yield* facet.replace([rule()])
        const deleted = yield* waitStatus(r2.run ?? "", "cancelled")
        assert.strictEqual(keyOf(deleted.error), "core.triggers.note.ruleDeleted")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a rule I turned off fires no more, and what it left waits for me", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule(), alone: null })
        const event = yield* ping()
        const waits = yield* firingOf(event, "r-1", "core")
        assert.strictEqual(waits.outcome, "held")
        yield* client.SaveRule({ rule: rule({ enabled: false }) })
        const next = yield* ping()
        // Read in order: one more event, fired by nothing.
        yield* Effect.sleep("100 millis")
        assert.isFalse((yield* (yield* Rules).firings).some((one) => one.event.id === next))
        const still = yield* firingOf(event, "r-1", "core")
        assert.deepStrictEqual([still.outcome, still.run], ["held", waits.run])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a launch that dies skips the firing, saying why, never launching", () =>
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
          ["skipped", null, "core.triggers.note.launchFailed"],
        )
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

  it.live("keeps my own rules apart: saved, withdrawn and deleted as the core's", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerAcme(() => Effect.void)
        const rules = yield* Rules
        const engine = yield* TriggerEngine
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        const mine = yield* client.SaveRule({ rule: rule(), alone: null })
        assert.strictEqual(mine.owner, "core")
        yield* rules.save("acme", rule())
        const event = yield* ping()
        const waiting = yield* firingOf(event, "r-1", "core")
        const theirs = yield* firingOf(event, "r-1", "acme")
        assert.deepStrictEqual([waiting.outcome, theirs.outcome], ["held", "held"])

        // A plugin withdraws what its own rules left in the queue, never mine.
        const refused = yield* Effect.flip(engine.withdraw("acme", [waiting.run ?? ""]))
        assert.strictEqual(keyOf(refused.message), "core.triggers.refused.notTheirs")
        yield* engine.withdraw("acme", [theirs.run ?? ""])
        yield* waitStatus(theirs.run ?? "", "cancelled")
        assert.strictEqual((yield* (yield* Runs).get(waiting.run ?? "")).status, "queued")

        // Deleting my rule cancels what it left in the queue; the plugin's rule stays.
        yield* client.DeleteRule({ id: "r-1" })
        const gone = yield* waitStatus(waiting.run ?? "", "cancelled")
        assert.strictEqual(keyOf(gone.error), "core.triggers.note.ruleDeleted")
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

/** An action that runs in a workspace: what a rule that starts at a time launches. */
const DAILY = { kind: "clocky", name: "daily" } as const

/** The action kind `clocky`, whose one action, `daily`, runs `body` in a workspace. */
const registerDaily = (body: ActionKind["start"], patch: Partial<ActionDef> = {}) =>
  Effect.flatMap(Catalog, (catalog) =>
    catalog.registerActionKind("clocky", {
      kind: "clocky",
      label: literal("Clocky"),
      definitions: Stream.concat(
        Stream.make([{ ...triage, name: "daily", bindings: [{ kind: WORKSPACE_KIND }], ...patch }]),
        Stream.never,
      ),
      withoutWorkspace: true,
      start: body,
    }),
  )

/** A rule that launches `daily` every day at 09:00, in the workspace `api`. */
const daily = (patch: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "daily",
  name: "Daily review",
  enabled: true,
  on: [],
  where: {},
  subject: DAILY,
  inputs: {},
  workspace: "api",
  schedule: {
    when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], at: ["09:00"] },
    late: DEFAULT_LATE,
  },
  ...patch,
})

/** The clock's ring of the rule `rule` for `dueAt`, as `ScheduleAlarmsLive` records it; its id. */
const dueRing = (
  dueAt: number,
  patch: Partial<{ lateMinutes: number; missed: number; why: string; run: boolean }> = {},
  rule = "core/daily",
) =>
  Effect.flatMap(Events, (events) =>
    events.dispatch(
      dueEventOf({
        alarm: `rule/${rule}`,
        dueAt,
        lateMs: (patch.lateMinutes ?? 0) * 60_000,
        missed: patch.missed ?? 0,
        why: (patch.why ?? "onTime") as "onTime",
        run: patch.run ?? true,
      }),
    ),
  ).pipe(Effect.map((dispatched) => dispatched.event.id))

/** The firing kept for the event `event` of the rule `id` of `owner`, whole. */
const firingKept = (event: string, id = "daily", owner = "core") =>
  Effect.gen(function* () {
    yield* firingOf(event, id, owner)
    const found = (yield* (yield* Rules).firings).find(
      (one) => one.id === firingIdOf({ owner, id }, event),
    )
    if (found === undefined) return yield* Effect.die(new Error("no firing"))
    return found
  })

const NINE = Date.parse("2026-12-18T09:00:00Z")
const DAY = 86_400_000

describe("a rule that starts at a time", () => {
  it.live("missed while the machine slept, runs once and says why; too late, it is skipped", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDaily(() => Effect.void)
        yield* saveAlone("core", daily())
        // A ring 40 minutes late, standing for two earlier ones: one run, its line says why.
        const late = yield* dueRing(NINE, { lateMinutes: 40, missed: 2, why: "asleep" })
        const fired = yield* firingOf(late, "daily", "core")
        assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
        assert.isNull(fired.target)
        const kept = yield* firingKept(late)
        assert.deepStrictEqual(kept.due, { at: NINE, lateMinutes: 40, missed: 2, why: "asleep" })
        const run = yield* succeeded(fired.run)
        assert.deepStrictEqual(run.placement.workspace, "api")
        // The same ring twice records once: one event, one firing.
        const again = yield* (yield* Events).dispatch(
          dueEventOf({
            alarm: "rule/core/daily",
            dueAt: NINE,
            lateMs: 40 * 60_000,
            missed: 2,
            why: "asleep",
            run: true,
          }),
        )
        assert.strictEqual(again.event.id, late)
        // Too late for its policy (Daive was off 14 hours): skipped, saying so.
        const tooLate = yield* dueRing(NINE + DAY, { lateMinutes: 840, why: "off", run: false })
        const skipped = yield* firingOf(tooLate, "daily", "core")
        assert.deepStrictEqual(
          [skipped.outcome, keyOf(skipped.note)],
          ["skipped", "core.clock.late.tooLate"],
        )
        // A rule on events is never saved on a due time, and a scheduled one never fires on another's.
        yield* (yield* Rules).save("core", daily({ id: "other" }))
        const onDue = yield* Effect.flip(
          (yield* Rules).save("core", rule({ id: "on-events", on: ["core.clock.due"] })),
        )
        assert.strictEqual(keyOf(onDue.message), "core.triggers.refused.dueOnEvents")
        const theirs = yield* dueRing(NINE + 2 * DAY, {}, "core/daily")
        yield* firingOf(theirs, "daily", "core")
        const all = yield* (yield* Rules).firings
        assert.isFalse(all.some((one) => one.rule === "other" || one.rule === "on-events"))
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("never runs twice at once: the one before still runs, the due time is skipped", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const release = yield* Deferred.make<void>()
        yield* registerDaily(() => Deferred.await(release))
        yield* saveAlone("core", daily())
        const first = yield* firingOf(yield* dueRing(NINE), "daily", "core")
        assert.strictEqual(first.outcome, "started")
        yield* waitStatus(first.run ?? "", "running")
        const second = yield* firingOf(yield* dueRing(NINE + DAY), "daily", "core")
        assert.deepStrictEqual(
          [second.outcome, second.run, keyOf(second.note)],
          ["skipped", first.run, "core.triggers.note.lastRunNotEnded"],
        )
        yield* Deferred.succeed(release, undefined)
        yield* succeeded(first.run)
        const third = yield* firingOf(yield* dueRing(NINE + 2 * DAY), "daily", "core")
        assert.strictEqual(third.outcome, "started")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("five mornings without my answer leave one request, the last, which says 4 missed", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDaily(() => Effect.void)
        // It asks me first: each morning's run waits for my go-ahead.
        yield* (yield* Rules).save("core", daily())
        const runs: Array<string> = []
        let last: Firing | null = null
        for (let day = 0; day < 5; day++) {
          const event = yield* dueRing(NINE + day * DAY)
          const fired = yield* firingOf(event, "daily", "core")
          assert.deepStrictEqual([fired.outcome, fired.mode], ["held", "ask"])
          runs.push(fired.run ?? "")
          last = yield* firingKept(event)
        }
        assert.strictEqual(last?.replaced, 4)
        // The four before are cancelled, saying which replaced them; the last waits for me.
        for (const id of runs.slice(0, 4)) {
          const gone = yield* waitStatus(id, "cancelled")
          assert.strictEqual(keyOf(gone.error), "core.triggers.note.replaced")
        }
        const waits = yield* (yield* Runs).get(runs[4] ?? "")
        assert.deepStrictEqual([waits.status, waits.hold?.approval], ["queued", true])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("needs a workspace, and starts again from now when its time changes", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const rules = yield* Rules
        yield* registerDaily(() => Effect.void)
        const { workspace: _, ...nowhere } = daily()
        const refused = yield* Effect.flip(rules.save("core", nowhere))
        assert.strictEqual(keyOf(refused.message), "core.triggers.refused.scheduleWorkspace")
        assert.deepStrictEqual(yield* rules.list, [])
        // Its events and conditions are dropped: it fires at a time alone.
        const saved = yield* rules.save("core", daily({ on: ["custom.ping"], where: { a: "b" } }))
        assert.deepStrictEqual([saved.on, saved.where], [[], {}])
        yield* Effect.sleep("5 millis")
        const renamed = yield* rules.save("core", daily({ name: "Renamed" }))
        assert.strictEqual(renamed.since, saved.since)
        yield* Effect.sleep("5 millis")
        const moved = yield* rules.save(
          "core",
          daily({
            schedule: { when: { _tag: "Days", days: ["mon"], at: ["10:00"] }, late: DEFAULT_LATE },
          }),
        )
        assert.isAbove(moved.since, saved.since)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
  it.live("needs no workspace for an action that works in none, nor for one not there yet", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const rules = yield* Rules
        const { workspace: _, ...nowhere } = daily()
        // Its plugin is not loaded yet: a rule kept before is not refused for it.
        assert.isUndefined((yield* rules.save("core", nowhere)).workspace)
        yield* registerDaily(() => Effect.void, {
          bindings: [],
          placement: { _tag: "NoWorkspace" },
        })
        yield* saveAlone("core", nowhere)
        const fired = yield* firingOf(yield* dueRing(NINE), "daily", "core")
        assert.strictEqual(fired.outcome, "started")
        const run = yield* waitStatus(fired.run ?? "", "succeeded")
        assert.isNull(run.placement.workspace)
        assert.deepStrictEqual(run.targets, {})
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
  it.live("three failures alone take Alone back, told once; my yes clears it", () =>
    withHome((home, folder) => {
      const kept = told()
      return Effect.gen(function* () {
        let broken = true
        yield* registerDaily(() =>
          broken ? Effect.fail(new RunFailed({ message: literal("Broke.") })) : Effect.void,
        )
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* saveAlone("core", daily())
        const failedAt = (day: number) =>
          Effect.gen(function* () {
            const fired = yield* firingOf(yield* dueRing(NINE + day * DAY), "daily", "core")
            assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "alone"])
            return yield* waitStatus(fired.run ?? "", "failed")
          })
        yield* failedAt(0)
        yield* failedAt(1)
        // Two failures: still alone.
        yield* standingOf("core", "daily", (standing) => standing === "alone")
        const third = yield* failedAt(2)
        const asks = yield* standingOf("core", "daily", (standing) => standing === "ask")
        assert.strictEqual(asks?.fellBack?.run, third.id)
        assert.isNull(asks?.allowed)
        const fellBack = (yield* eventually(
          Effect.sync(() => kept.notices.filter((one) => one.kind === AUTOMATION_FELL_BACK_KIND)),
          (all) => all.length > 0,
        ))[0]
        assert.deepStrictEqual(
          [fellBack?.key, fellBack?.href, keyOf(fellBack?.title)],
          [
            fellBackNoticeKey("core/daily"),
            "/automations?rule=core%2Fdaily",
            "core.notifications.notice.fellBack.title",
          ],
        )
        // Its next due time waits for my go-ahead, and nothing is told again.
        const held = yield* firingOf(yield* dueRing(NINE + 3 * DAY), "daily", "core")
        assert.deepStrictEqual([held.outcome, held.mode], ["held", "ask"])
        yield* Effect.sleep("100 millis")
        assert.lengthOf(
          kept.notices.filter((one) => one.kind === AUTOMATION_FELL_BACK_KIND),
          1,
        )
        // My yes again: it starts alone, it no longer says it fell back, and the notice is read.
        broken = false
        yield* client.AllowAlone({
          owner: "core",
          rule: "daily",
          seen: yield* seenNow("core", "daily"),
        })
        const again = yield* standingOf("core", "daily", (standing) => standing === "alone")
        assert.isUndefined(again?.fellBack)
        yield* eventually(
          Effect.sync(() => kept.ended),
          (ended) => ended.includes(fellBackNoticeKey("core/daily")),
        )
        assert.include(kept.ended, fellBackNoticeKey("core/daily"))
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)], kept)), Effect.scoped)
    }),
  )

  it.live("a success alone of an action that opens a session tells nothing; a failure tells", () =>
    withHome((home, folder) => {
      const runsKept = seenByRuns()
      return Effect.gen(function* () {
        let broken = false
        const catalog = yield* Catalog
        yield* catalog.registerActionKind("agenty", {
          kind: "agenty",
          label: literal("Agenty"),
          definitions: Stream.concat(
            Stream.make([{ ...triage, name: "daily", bindings: [{ kind: WORKSPACE_KIND }] }]),
            Stream.never,
          ),
          alwaysOpensSession: true,
          // It opens its session and lets its turn end well, as an agent does.
          start: (scope) =>
            broken
              ? Effect.fail(new RunFailed({ message: literal("Broke.") }))
              : Effect.gen(function* () {
                  const session = yield* scope.openSession({})
                  yield* session.send("Review what changed")
                  yield* Stream.runHead(
                    session.watch.pipe(
                      Stream.filter((entry) => entry.event._tag === "TurnFinished"),
                    ),
                  ).pipe(Effect.timeout("10 seconds"))
                }).pipe(Effect.orDie),
        })
        yield* saveAlone("core", daily({ subject: { kind: "agenty", name: "daily" } }))
        const ok = yield* firingOf(yield* dueRing(NINE), "daily", "core")
        assert.strictEqual(ok.outcome, "started")
        const done = yield* succeeded(ok.run)
        const opened = done.sessions[0] ?? ""
        assert.notStrictEqual(opened, "")
        // Its session ended its turn well: it tells nothing either, the summary waits in it.
        yield* Effect.sleep("100 millis")
        assert.deepStrictEqual(
          runsKept.sessionNotices.filter((one) => one.session === opened),
          [],
        )
        broken = true
        const ko = yield* firingOf(yield* dueRing(NINE + DAY), "daily", "core")
        yield* waitStatus(ko.run ?? "", "failed")
        yield* eventually(
          Effect.sync(() => runsKept.notices),
          (all) => all.some((one) => one.key === runNoticeKey(ko.run ?? "")),
        )
        assert.isFalse(runsKept.notices.some((one) => one.key === runNoticeKey(ok.run ?? "")))
        assert.deepStrictEqual(
          runsKept.notices
            .filter((one) => one.key === runNoticeKey(ko.run ?? ""))
            .map((one) => one.kind),
          ["run.failed"],
        )
      }).pipe(
        Effect.provide(
          triggersApp(home, [workspaceAt("api", folder)], told(), undefined, undefined, runsKept),
        ),
        Effect.scoped,
      )
    }),
  )

  it.live("a rule whose plugin is not here does not start, and stays as it was", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDaily(() => Effect.void)
        const saved = yield* saveAlone("gone", daily())
        const fired = yield* firingOf(yield* dueRing(NINE, {}, "gone/daily"), "daily", "gone")
        assert.deepStrictEqual(
          [fired.outcome, keyOf(fired.note)],
          ["skipped", "core.triggers.note.ownerGone"],
        )
        // Still saved, still allowed, as it was.
        const now = (yield* (yield* Rules).list).find((one) => one.owner === "gone")
        assert.deepStrictEqual(now, saved)
      }).pipe(
        Effect.provide(
          triggersApp(
            home,
            [workspaceAt("api", folder)],
            told(),
            undefined,
            undefined,
            undefined,
            (owner) => owner !== "gone",
          ),
        ),
        Effect.scoped,
      ),
    ),
  )

  it.live("paused and resumed by its owner, it still starts alone: a pause is not what I saw", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDaily(() => Effect.void)
        const rules = yield* Rules
        yield* saveAlone("acme", daily())
        yield* standingOf("acme", "daily", (standing) => standing === "alone")
        const every9 = {
          when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:00"] },
          late: DEFAULT_LATE,
        } as const
        // Another moment asks me again.
        const moved = yield* rules.save("acme", daily({ schedule: every9 }))
        yield* standingOf("acme", "daily", (standing) => standing === "changed")
        // My yes again, then its plugin pauses it until tomorrow: it still starts alone.
        yield* rules.allow("acme", "daily", yield* seenNow("acme", "daily"))
        const paused = yield* rules.save(
          "acme",
          daily({ schedule: { ...every9, notBefore: NINE + DAY } }),
        )
        assert.strictEqual(paused.schedule?.notBefore, NINE + DAY)
        assert.strictEqual(paused.since, moved.since)
        const view = yield* standingOf("acme", "daily", (standing) => standing === "alone")
        assert.deepStrictEqual(view?.sight?.schedule, every9)
        // Resumed: its pause is gone from it, and it still starts alone.
        const resumed = yield* rules.save(
          "acme",
          daily({ schedule: { ...every9, notBefore: null } }),
        )
        assert.deepStrictEqual(resumed.schedule, every9)
        assert.strictEqual(resumed.since, paused.since)
        yield* standingOf("acme", "daily", (standing) => standing === "alone")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
})

/** The issue kind and an action kind `acme` that says it can run dry, its one action `triage`. */
const registerDry = (body: ActionKind["start"]) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("acme", issueKind)
    yield* catalog.registerActionKind("acme", {
      kind: "acme",
      label: literal("Acme"),
      definitions: Stream.concat(Stream.make([triage]), Stream.never),
      dryRuns: true,
      start: body,
    })
  })

/** The issue `id` of the tracker. */
const issue = (id: number): EntityRef => ({ kind: "acme.issue", id: String(id) })

describe("a rule that starts as a dry run", () => {
  it.live(
    "starts on its own as a dry run, skips what comes while five wait for me, tells me once",
    () =>
      withHome((home, folder) => {
        const kept = told()
        return Effect.gen(function* () {
          yield* registerDry(() => Effect.void)
          const client = yield* RpcTest.makeClient(TriggerRpcs)
          const saved = yield* client.SaveRule({ rule: rule({ start: "shadow" }) })
          assert.isNotNull(saved.shadow ?? null)
          assert.isUndefined((saved as { start?: unknown }).start)
          yield* standingOf("core", "r-1", (one) => one === "shadow")

          const runs: Array<string> = []
          for (const n of [1, 2, 3, 4, 5]) {
            const fired = yield* firingOf(yield* ping(issue(n)), "r-1", "core")
            assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "shadow"])
            const run = yield* succeeded(fired.run)
            // A dry run, the rule behind it: what it would write is held, never sent.
            assert.deepStrictEqual([run.grant.shadow, run.grant.behind], [true, "rule"])
            runs.push(run.id)
          }
          // Five I have not looked at: the sixth is skipped, never left to wait for me.
          const sixth = yield* firingOf(yield* ping(issue(6)), "r-1", "core")
          assert.deepStrictEqual(
            [sixth.outcome, keyOf(sixth.note)],
            ["skipped", "core.triggers.note.dryRunsToReview"],
          )
          yield* eventually(
            Effect.sync(() => kept.notices.filter((one) => one.kind === AUTOMATION_DRY_RUNS_KIND)),
            (told) => told.length > 0,
          )
          const notices = kept.notices.filter((one) => one.kind === AUTOMATION_DRY_RUNS_KIND)
          assert.deepStrictEqual(
            notices.map((one) => [one.key, one.href]),
            [[dryRunsNoticeKey("core/r-1"), "/automations?rule=core%2Fr-1"]],
          )

          const listed = yield* client.ListDryRuns({ owner: "core", rule: "r-1" })
          assert.deepStrictEqual(
            [listed.total, listed.unseen, listed.failed, listed.held],
            [5, 5, 0, 0],
          )
          assert.deepStrictEqual(listed.runs.map((one) => one.run.id).toSorted(), runs.toSorted())
          assert.isTrue(listed.runs.every((one) => one.run.shadow === true))

          // I look at them: it starts again, and its notice is read.
          const newest = Math.max(...listed.runs.map((one) => one.run.createdAt))
          yield* client.SeenDryRuns({ owner: "core", rule: "r-1", upTo: newest })
          const looked = yield* client.ListDryRuns({ owner: "core", rule: "r-1" })
          assert.strictEqual(looked.unseen, 0)
          yield* eventually(
            Effect.sync(() => kept.ended),
            (ended) => ended.includes(dryRunsNoticeKey("core/r-1")),
          )
          const seventh = yield* firingOf(yield* ping(issue(7)), "r-1", "core")
          assert.deepStrictEqual([seventh.outcome, seventh.mode], ["started", "shadow"])
          assert.strictEqual(
            kept.notices.filter((one) => one.kind === AUTOMATION_DRY_RUNS_KIND).length,
            1,
          )
          // What is gone is refused.
          const gone = yield* client.ListDryRuns({ owner: "core", rule: "nope" }).pipe(Effect.flip)
          assert.strictEqual(keyOf(gone.message), "core.triggers.release.ruleGone")
        }).pipe(
          Effect.provide(triggersApp(home, [workspaceAt("api", folder)], kept)),
          Effect.scoped,
        )
      }),
  )

  it.live("counts its dry runs of the day apart; goes live both ways, and back with Undo", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDry(() => Effect.void)
        yield* setGuardrails({ perRuleDay: 2 })
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule({ start: "shadow" }) })
        for (const n of [1, 2]) {
          const fired = yield* firingOf(yield* ping(issue(n)), "r-1", "core")
          yield* succeeded(fired.run)
        }
        const capped = yield* firingOf(yield* ping(issue(3)), "r-1", "core")
        assert.deepStrictEqual(
          [capped.outcome, keyOf(capped.note)],
          ["skipped", "core.triggers.note.dryRunCap"],
        )

        // Go live, alone: the cap of the day is not eaten by its dry runs.
        yield* client.AllowAlone({ owner: "core", rule: "r-1", seen: yield* seenNow("core") })
        const live = yield* standingOf("core", "r-1", (one) => one === "alone")
        assert.isNull(live?.shadow ?? null)
        const alone = yield* firingOf(yield* ping(issue(4)), "r-1", "core")
        assert.deepStrictEqual([alone.outcome, alone.mode], ["started", "alone"])
        const real = yield* succeeded(alone.run)
        assert.isFalse(real.grant.shadow)

        // Undo: a dry run again, my yes dropped; its dry runs of the day still counted.
        yield* client.DryRunRule({ owner: "core", rule: "r-1" })
        const again = yield* standingOf("core", "r-1", (one) => one === "shadow")
        assert.isNull(again?.allowed)
        const still = yield* firingOf(yield* ping(issue(5)), "r-1", "core")
        assert.deepStrictEqual(
          [still.outcome, keyOf(still.note)],
          ["skipped", "core.triggers.note.dryRunCap"],
        )

        // Go live, asking first: its next run waits for my go-ahead.
        yield* client.AskFirst({ owner: "core", rule: "r-1" })
        yield* standingOf("core", "r-1", (one) => one === "ask")
        const asks = yield* firingOf(yield* ping(issue(6)), "r-1", "core")
        assert.deepStrictEqual([asks.outcome, asks.mode], ["held", "ask"])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("a plugin's new rule may start as a dry run; saving it again changes nothing", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDry(() => Effect.void)
        const facet = rulesFacetOf(yield* Rules, yield* TriggerEngine, yield* Preferences, "acme")
        const [born] = yield* facet.replace([rule({ start: "shadow" })])
        assert.isNotNull(born?.shadow ?? null)
        // `start` is read when it is created, never after.
        const [kept] = yield* facet.replace([rule({ start: "ask", name: "Renamed" })])
        assert.deepStrictEqual(kept?.shadow, born?.shadow)
        const fired = yield* firingOf(yield* ping())
        assert.deepStrictEqual([fired.outcome, fired.mode], ["started", "shadow"])

        // I let it go live, alone: what it saves again keeps my choice.
        yield* (yield* Rules).allow("acme", "r-1", yield* seenNow("acme"))
        const [live] = yield* facet.replace([rule({ start: "shadow", name: "Again" })])
        assert.isNull(live?.shadow ?? null)
        assert.isNotNull(live?.allowed ?? null)
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("Dry run again makes a run that waits for my go-ahead a dry run", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDry(() => Effect.void)
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        yield* client.SaveRule({ rule: rule() })
        const waits = yield* firingOf(yield* ping(), "r-1", "core")
        assert.strictEqual(waits.outcome, "held")
        yield* client.DryRunRule({ owner: "core", rule: "r-1" })
        const shadowed = yield* (yield* Runs).get(waits.run ?? "")
        assert.isTrue(shadowed.grant.shadow)
        yield* approve(waits.run ?? "")
        const ran = yield* succeeded(waits.run)
        assert.deepStrictEqual([ran.grant.shadow, ran.grant.behind], [true, "me"])
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
})

describe("Last 7 days, and Dry run on this", () => {
  it.live("replays a rule I write on the events kept, and runs it dry on one of them as mine", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* registerDry(() => Effect.void)
        yield* setGuardrails({ perRuleDay: 2 })
        const client = yield* RpcTest.makeClient(TriggerRpcs)
        // Before the rule exists: nothing fires, but the replay sees them.
        const first = yield* ping(issue(1))
        yield* ping(issue(1))
        yield* ping(issue(2))
        yield* ping(issue(3), {}, { byDaive: true })
        yield* ping(issue(4), {}, { shadow: true })
        const replayed = yield* client.ListBacktest({ spec: rule() })
        assert.deepStrictEqual([replayed.started, replayed.capped], [2, 1])
        assert.isNotNull(replayed.firstCap)
        assert.deepStrictEqual(
          replayed.moments.map((one) => [one.target?.id, one.capped]),
          [
            ["2", true],
            ["1", false],
            ["1", false],
          ],
        )
        assert.deepStrictEqual(
          replayed.targets.map((one) => [one.target.id, one.count]),
          [["1", 2]],
        )
        // Nothing was launched, nothing kept.
        assert.deepStrictEqual(yield* (yield* Rules).firings, [])
        const other = yield* client.ListBacktest({ spec: rule({ on: ["custom.other"] }) })
        assert.deepStrictEqual([other.started, other.moments.length], [0, 0])

        // Saved, it asks first: its firing of a new event waits, its run of the rule and event.
        yield* client.SaveRule({ rule: rule() })
        const event = yield* ping(issue(5))
        const waits = yield* firingOf(event, "r-1", "core")
        assert.strictEqual(waits.run, ruleRunIdOf("core/r-1", event))

        // Dry run on this: mine, a dry run, never the run of a firing, and no firing kept.
        const before = (yield* (yield* Rules).firings).length
        const dry = yield* client.DryRunOn({ owner: "core", rule: "r-1", event })
        assert.notStrictEqual(dry.run, waits.run)
        const ran = yield* succeeded(dry.run)
        assert.deepStrictEqual([ran.grant.shadow, ran.grant.behind], [true, "me"])
        assert.strictEqual((yield* (yield* Rules).firings).length, before)
        // An event before the rule existed, too; neither counts among its own dry runs.
        const past = yield* client.DryRunOn({ owner: "core", rule: "r-1", event: first })
        yield* succeeded(past.run)
        const listed = yield* client.ListDryRuns({ owner: "core", rule: "r-1" })
        assert.strictEqual(listed.total, 0)

        // What is gone is refused, with why.
        const gone = yield* client
          .DryRunOn({ owner: "core", rule: "r-1", event: "ev-nope-1" })
          .pipe(Effect.flip)
        assert.strictEqual(keyOf(gone.message), "core.triggers.note.eventGone")
        const noRule = yield* client
          .DryRunOn({ owner: "core", rule: "nope", event })
          .pipe(Effect.flip)
        assert.strictEqual(keyOf(noRule.message), "core.triggers.release.ruleGone")
      }).pipe(Effect.provide(triggersApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )
})
