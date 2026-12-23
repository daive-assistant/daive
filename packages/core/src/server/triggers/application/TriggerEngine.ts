import {
  type AloneSight,
  aloneHeldUntil,
  aloneSightOf,
  BACKTEST_DAYS,
  type Backtest,
  CLOCK_DUE_EVENT,
  ClockMessages,
  cursorOf,
  type DaiveEvent,
  DRY_RUNS_SHOWN,
  type DryRuns,
  type EntityRef,
  type Firing,
  firingIdOf,
  inputsFromEvent,
  isRunUnderWay,
  LaunchRefused,
  Refused,
  type Rule,
  type RuleSpec,
  type RuleStanding,
  type Run,
  type RunSummary,
  ruleKeyOf,
  ruleMatches,
  standingOf,
  subjectKey,
  type Text,
  TriggersMessages,
  workingOf,
} from "@daive/sdk/contracts"
import { calendarDayOf } from "@daive/sdk/i18n"
import type { TriggerLaunch } from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Option,
  Queue,
  Schedule,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Events } from "../../events/index.ts"
import { Redactor } from "../../platform/index.ts"
import {
  gateStateOf,
  Launcher,
  READY_WITHIN_MS,
  RunClock,
  RunStore,
  Runs,
  ruleRunIdOf,
  summaryOf,
  triggerKeyOf,
} from "../../runs/index.ts"
import { Preferences } from "../../settings/index.ts"
import { backtestOf } from "../domain/backtest.ts"
import { dueAtOf, type HeldEvents, heldIn } from "../domain/gather.ts"
import {
  AUTOMATION_FELL_BACK_KIND,
  fellBackNoticeKey,
  fellBackNoticeOf,
} from "../domain/notices.ts"
import {
  dryRunsDue,
  dryRunsOfRule,
  dueOf,
  fellBackRunOf,
  heldBackOf,
  isQueuedOfOwner,
  launchedFor,
  launchedOn,
  nameOf,
  orphanedRuns,
  RULE_RUNS_WAITING,
  replacedCountOf,
  ruleIn,
  ruleRunsBefore,
  settledFiring,
  triggeredOn,
  unseenDryRuns,
  waitingOfRule,
  whyNotAlone,
} from "../domain/rules.ts"
import { ActionsNow } from "../ports/ActionsNow.ts"
import { AutomationNotices } from "../ports/AutomationNotices.ts"
import { RuleOwners } from "../ports/RuleOwners.ts"
import { Rules } from "./Rules.ts"

const DAY = 86_400_000

/** The calendar day of a moment, in the machine's time zone: the cap of a day counts by it. */
const dayOf = (at: number): string => calendarDayOf(at)

/**
 * The one firing engine, for as long as the core runs. It reads every event from where it stopped
 * and, for each rule that fires on it (`ruleMatches`: never on what Daive itself made happen), keeps
 * a firing once (a rule fires once per event, across restarts) and launches its action on the
 * event's entity: its run goes in the queue, where the gate starts it.
 * - a rule that asks first (what a new rule does) makes a run that waits for my go-ahead there;
 * - a rule I let start alone, whoever owns it, is judged on what it would start alone now (its
 *   action of this moment, `ActionsNow`): changed since my yes, its run waits for my go-ahead,
 *   saying why; its action unknown, it is skipped; as I saw it, its run starts alone (the rule
 *   behind it), unless a guardrail of Settings › Automations holds it: the depth of the chain, the
 *   cap of its run's tree and the same action already there on the target skip it, the cap of its
 *   day lets its run wait for my go-ahead. The pause and the places what starts alone may take at
 *   once are the queue's (`admit`): its run waits there.
 * - a rule that starts as a dry run (`Rule.shadow`), whoever owns it, follows the path of a start
 *   alone, its run a dry run (`Grant.shadow`), which never becomes a request for my go-ahead: what a
 *   guardrail holds (the depth, the cap of its run's tree, the same action there, the cap of its
 *   day, counted apart from its live starts) is skipped with its note, and so is what happens while
 *   `DRY_RUNS_BEFORE_REVIEW` of its dry runs wait for me to look at them.
 * Every firing is skipped when `RULE_RUNS_WAITING` runs of its rule already wait, and when its plan
 * needs me (a workspace, an input): a run needs a whole plan. A launch is kept before it is made:
 * a restart launches it again, and the run's id, of the rule and the event, makes it once.
 *
 * A rule that gathers (`RuleSpec.gather`), whichever way it starts, does not fire on its event: the
 * event is held with those of its target (`Rules.hold`), and fires once with the last of them, on
 * the same path and under the same guardrails, once it is due (`dueAtOf`) and no run of its action
 * is under way there, one that waits in the queue or for my go-ahead included. Until then it goes
 * on holding, so that nothing that happens during a run is lost to it.
 *
 * `launchFor` is what a plugin launches alone, with no rule (its `Triggers` facet): its run goes in
 * the queue as a rule's that starts alone; past the cap of its trigger's day, it waits for my
 * go-ahead. The pause and the places at once hold it in the queue, never refused.
 *
 * `resumeFor` is the core's Resume a plugin asks for (its `Runs` facet): a run I am not behind
 * (`Grant.behind`), a step of one too, goes on only outside the pause and within the places what
 * starts alone may take (counted as the gate counts them), refused with why otherwise. Whoever
 * launched it, its body is entered with nobody behind it: the plugin's gesture is not mine. My own
 * Resume (`ResumeRun`) is not held.
 *
 * `forget` cancels the runs a removed rule left in the queue; `withdraw`, those a plugin's rules
 * launched that it no longer wants.
 */
export class TriggerEngine extends Context.Service<
  TriggerEngine,
  {
    /** Launches `launch` of the plugin `plugin` alone: its run, in the queue. */
    readonly launchFor: (plugin: string, launch: TriggerLaunch) => Effect.Effect<Run, LaunchRefused>
    /** The core's Resume of the run `id`, asked by a plugin; refused with the guardrail that holds it. */
    readonly resumeFor: (id: string) => Effect.Effect<RunSummary, Refused>
    /**
     * The runs the rules of `owner` that are gone left in the queue are cancelled, saying their
     * automation was deleted: after a rule is removed or replaced.
     */
    readonly forget: (owner: string) => Effect.Effect<void>
    /**
     * The runs `ids`, launched by rules of `owner` and still in the queue, are cancelled, saying
     * their automation withdrew them. Refused, nothing cancelled, when one is not such a run.
     */
    readonly withdraw: (owner: string, ids: ReadonlyArray<string>) => Effect.Effect<void, Refused>
    /** The dry runs the rule `rule` of `owner` launched on its own, kept now. Refused when it is gone. */
    readonly dryRuns: (owner: string, rule: string) => Effect.Effect<DryRuns, Refused>
    /**
     * The rule `rule` of `owner` starts as a dry run again; its runs that wait for my go-ahead
     * become dry runs, which my go-ahead launches so. Refused when it is gone.
     */
    readonly dryRunAgain: (owner: string, rule: string) => Effect.Effect<void, Refused>
    /**
     * What `spec`, as I write it, would have done on the events kept of the last `BACKTEST_DAYS`
     * days: nothing launched, nothing kept.
     */
    readonly backtest: (spec: RuleSpec) => Effect.Effect<Backtest>
    /**
     * A dry run of the rule `rule` of `owner` on the kept event `event`, mine ("Dry run on this"):
     * no firing kept, its run never one of the rule's own. Refused with why.
     */
    readonly dryRunOn: (
      owner: string,
      rule: string,
      event: string,
    ) => Effect.Effect<Run, LaunchRefused>
  }
>()("@daive/core/server/triggers/TriggerEngine") {
  static readonly layer = Layer.effect(
    TriggerEngine,
    Effect.suspend(() => make),
  )
}

/** The keys of the notes a firing of an older home may keep as the reason its run waits for me. */
const KEPT_NOTES = new Set(
  ["note.changed", "note.capReached", "note.paused", "note.atOnce"].map(
    (key) => `core.triggers.${key}`,
  ),
)

const make = Effect.gen(function* () {
  const rules = yield* Rules
  const events = yield* Events
  const launcher = yield* Launcher
  const runs = yield* Runs
  const preferences = yield* Preferences
  const store = yield* RunStore
  const redactor = yield* Redactor
  const actionsNow = yield* ActionsNow
  const clock = yield* RunClock
  const owners = yield* RuleOwners
  const notices = yield* AutomationNotices
  const openedAt = yield* Clock.currentTimeMillis

  /** A cause as the log may keep it: scrubbed of the vault's secrets. */
  const loggable = (cause: Cause.Cause<unknown>) =>
    Effect.map(redactor.scrubber, (scrub) => scrub(Cause.pretty(cause)))

  // Where the reading starts: where it stopped, or now on the very first start.
  const from = (yield* rules.readUpTo) ?? { at: yield* Clock.currentTimeMillis, id: "" }

  /** A run of `rule`'s action on `target` that is not over (one in the queue included), if one is. */
  const liveOn = (rule: Rule, target: EntityRef) =>
    Stream.runHead(runs.changes({ subject: subjectKey(rule.subject), target, limit: 20 })).pipe(
      Effect.map((found) =>
        Option.getOrElse(found, () => []).find(
          (run) =>
            subjectKey(run.subject) === subjectKey(rule.subject) && isRunUnderWay(run.status),
        ),
      ),
    )

  /** The runs kept now. */
  const runsNow = SubscriptionRef.get(store.runs)

  /**
   * Where a firing on no target runs: the workspace of the run its event happened in, else the
   * rule's own (`RuleSpec.workspace`), else none (its plan needs one: it is skipped).
   */
  const workspaceOf = (rule: Rule, event: DaiveEvent, target: EntityRef | null) =>
    target !== null
      ? Effect.succeed(null)
      : event.scope?.run !== undefined
        ? runs.get(event.scope.run).pipe(
            Effect.map((run): string | null => run.placement.workspace),
            Effect.orElseSucceed(() => null),
            Effect.map((workspace) => workspace ?? rule.workspace ?? null),
          )
        : Effect.succeed(rule.workspace ?? null)

  /**
   * One launch alone at a time, from its guardrails to its run kept: a rule and a plugin's trigger
   * at the same moment never both take the last start of a day.
   */
  const oneAlone = (yield* Semaphore.make(1)).withPermits(1)

  /**
   * `firing` of `rule` on `event` launched: kept `launching` first, launched and settled in one
   * go (nothing stops it in between; a stop of Daive in between finds it launching, and launches it
   * again). `asks`: its run waits for my go-ahead, saying why. Settled `launched` with its run, or
   * `skipped` with why: a plan that needs me, the same action there meanwhile, a launch that died.
   * `again`: launched a second time, after a stop; the run the first made is given back as it is.
   * `shadow`: its run is a dry run, which starts on its own (`asks` is then `null`).
   */
  const launchFiring = (
    firing: Firing,
    rule: Rule,
    event: DaiveEvent,
    workspace: string | null,
    asks: Text | null,
    again = false,
    onTarget = true,
    shadow = false,
  ) =>
    Effect.uninterruptible(
      Effect.gen(function* () {
        const mode = asks !== null ? "ask" : shadow ? "shadow" : "alone"
        yield* rules.keep({ ...firing, mode, status: "launching", run: null, note: asks })
        const launched = yield* Effect.exit(
          launcher.launchByRule(rule, {
            event: event.id,
            depth: firing.depth,
            target: firing.target,
            workspace,
            outside: event.trust === "outside",
            inputs: inputsFromEvent(rule, event.data),
            // Checked again with the launch: a run of mine started meanwhile is not doubled.
            notTwice: asks === null && !again && onTarget,
            approval: asks,
            ...(shadow ? { shadow: true } : {}),
          }),
        )
        const at = yield* Clock.currentTimeMillis
        if (Exit.isSuccess(launched)) {
          return yield* rules.settle(firing.id, (one) =>
            settledFiring(one, "launched", at, { run: launched.value.id, note: asks }),
          )
        }
        const failure = Option.getOrUndefined(Exit.findErrorOption(launched))
        if (failure === undefined) {
          // A defect of the launch: skipped, with why, rather than launching until a restart.
          yield* Effect.logError("A rule could not be launched", yield* loggable(launched.cause))
          return yield* rules.settle(firing.id, (one) =>
            settledFiring(one, "skipped", at, {
              note: TriggersMessages.text("note.launchFailed"),
            }),
          )
        }
        // The same action there meanwhile: skipped, naming its run, as the check before does.
        const isBusy = failure.needs.some((need) => need._tag === "Busy")
        // Of a rule that gathers: its events are held still, and fire once that run is over.
        if (isBusy && firing.gathered !== undefined) return yield* rules.takeBack(firing.id)
        const busy = firing.target === null ? undefined : yield* liveOn(rule, firing.target)
        yield* rules.settle(firing.id, (one) =>
          busy !== undefined && isBusy
            ? settledFiring(one, "skipped", at, {
                run: busy.id,
                note: TriggersMessages.text("note.busy"),
              })
            : settledFiring(one, "skipped", at, { note: heldBackOf(failure) }),
        )
      }),
    )

  /** How many dry runs of `rule` I have not looked at, its last look being `seenAt`. */
  const unseenOf = (rule: Rule, seenAt: number) =>
    Effect.map(runsNow, (all) =>
      unseenDryRuns(dryRunsOfRule(all.values(), ruleKeyOf(rule)), seenAt),
    )

  /**
   * A due time of `rule`, a rule that starts at a time (`firing`, of `event`, due at `dueAt`): two
   * of its runs never go at once. The one before still runs, or waits its turn: skipped, naming it.
   * Those that wait for my go-ahead and never left are cancelled, and this one waits in their
   * place, counting them (`Firing.replaced`): five mornings without an answer leave one request.
   * No cap of a day and no check of a target: it runs in its workspace. Then it launches as any
   * firing, alone or asking me first as the rule stands.
   */
  const fireDue = (
    firing: Firing,
    rule: Rule,
    event: DaiveEvent,
    standing: RuleStanding,
    sight: AloneSight | null,
    dueAt: number,
    skipped: (note: Text, run?: string | null) => Effect.Effect<void>,
  ) =>
    Effect.gen(function* () {
      const before = ruleRunsBefore((yield* runsNow).values(), ruleKeyOf(rule))
      if (before.underWay !== null) {
        return yield* skipped(TriggersMessages.text("note.lastRunNotEnded"), before.underWay)
      }
      const why = TriggersMessages.text("note.replaced", { at: dueAt })
      const cancelled: Array<string> = []
      for (const one of before.waitingForMe) {
        if (yield* launcher.cancelQueued(one, why)) cancelled.push(one)
        // My go-ahead came meanwhile: it left the queue, and runs.
        else return yield* skipped(TriggersMessages.text("note.lastRunNotEnded"), one)
      }
      const replacing: Firing =
        cancelled.length === 0
          ? firing
          : { ...firing, replaced: replacedCountOf(yield* rules.firings, cancelled) }
      const asks =
        standing === "ask"
          ? TriggersMessages.text("note.asks", { rule: nameOf(rule) })
          : standing === "changed"
            ? TriggersMessages.text("note.changed")
            : null
      const shadow = standing === "shadow"
      if (shadow) {
        // Its dry runs wait for me to look at them: what is due meanwhile is skipped.
        const unseen = yield* unseenOf(rule, rule.shadow?.seenAt ?? 0)
        if (dryRunsDue(unseen)) {
          return yield* skipped(TriggersMessages.text("note.dryRunsToReview", { count: unseen }))
        }
      }
      // Allowed before Daive kept what I saw: what it sees now is adopted as what I saw.
      if (asks === null && !shadow && rule.allowed?.saw === null && sight !== null) {
        yield* rules.adopt(rule.owner, rule.id, sight)
      }
      yield* launchFiring(
        replacing,
        rule,
        event,
        rule.workspace ?? null,
        asks,
        false,
        false,
        shadow,
      )
    })

  /**
   * `firing` of `rule`, a rule that starts as a dry run, on `event`: the path of a start alone, its
   * run a dry run. What a guardrail holds is skipped with its note, never left to my go-ahead: the
   * depth, the cap of its run's tree and of its day (its dry runs counted apart from its live
   * starts), the same action there; and what happens while its dry runs wait for me to look.
   */
  const fireDry = (
    firing: Firing,
    rule: Rule,
    event: DaiveEvent,
    skipped: (note: Text, run?: string | null) => Effect.Effect<void>,
  ) =>
    Effect.gen(function* () {
      const held = yield* rules.firings
      const now = yield* Clock.currentTimeMillis
      const guard = (yield* preferences.get).automations
      if (firing.depth > guard.depth) {
        return yield* skipped(TriggersMessages.text("note.depth", { depth: guard.depth }))
      }
      if (firing.root !== null) {
        const count = launchedFor(held, rule, firing.root, "shadow")
        if (count >= guard.perRun) {
          return yield* skipped(TriggersMessages.text("note.perRun", { count }))
        }
      }
      if (firing.target !== null) {
        const live = yield* liveOn(rule, firing.target)
        if (live !== undefined) {
          if (firing.gathered !== undefined) return
          return yield* skipped(TriggersMessages.text("note.busy"), live.id)
        }
      }
      const today = launchedOn(held, rule, dayOf(now), dayOf, "shadow")
      if (today >= (rule.perDay ?? guard.perRuleDay)) {
        return yield* skipped(TriggersMessages.text("note.dryRunCap", { count: today }))
      }
      const unseen = yield* unseenOf(rule, rule.shadow?.seenAt ?? 0)
      if (dryRunsDue(unseen)) {
        return yield* skipped(TriggersMessages.text("note.dryRunsToReview", { count: unseen }))
      }
      const waiting = waitingOfRule((yield* runsNow).values(), ruleKeyOf(rule))
      if (waiting >= RULE_RUNS_WAITING) {
        return yield* skipped(TriggersMessages.text("note.crowded", { count: waiting }))
      }
      const workspace = yield* workspaceOf(rule, event, firing.target)
      yield* launchFiring(firing, rule, event, workspace, null, false, true, true)
    })

  /**
   * `event` for the rule `given`; with `gathered`, the last of the events held for it: a run already
   * there then keeps no firing, and they are held still.
   */
  const fire = Effect.fn("triggers.TriggerEngine.fire")(function* (
    given: Rule,
    event: DaiveEvent,
    ownerHere = true,
    gathered: HeldEvents | null = null,
  ) {
    const id = firingIdOf(given, event.id)
    const held = yield* rules.firings
    // Fired already: read again after a restart.
    if (held.some((one) => one.id === id)) return
    // Read again under the lock: "Asks me first" chosen meanwhile holds what has not left yet.
    const rule =
      (yield* rules.list).find((one) => one.owner === given.owner && one.id === given.id) ?? given
    const sight = aloneSightOf(rule, yield* actionsNow.get(rule.subject))
    const standing = standingOf(rule.allowed, sight, rule.shadow ?? null)
    const now = yield* Clock.currentTimeMillis
    const target = event.entity ?? null
    const root = event.scope?.root ?? null
    const firing: Firing = {
      id,
      owner: rule.owner,
      rule: rule.id,
      ruleName: rule.name,
      event: { id: event.id, name: event.name, at: event.at },
      target,
      root,
      depth: (event.scope?.depth ?? 0) + 1,
      subject: rule.subject,
      mode: standing === "alone" ? "alone" : standing === "shadow" ? "shadow" : "ask",
      status: "launching",
      run: null,
      note: null,
      ...(gathered === null ? {} : { gathered: gathered.count }),
      at: now,
      settledAt: now,
    }
    // A due time of a rule that starts at a time: what it was, and how late.
    const due = event.name === CLOCK_DUE_EVENT ? dueOf(event) : null
    if (event.name === CLOCK_DUE_EVENT && due === null) return
    const fired: Firing =
      due === null
        ? firing
        : {
            ...firing,
            due: { at: due.at, lateMinutes: due.lateMinutes, missed: due.missed, why: due.why },
          }
    const skipped = (note: Text, run: string | null = null) =>
      rules.keep(settledFiring(fired, "skipped", now, { note, run }))
    // Its plugin is not here: it stays saved, and starts nothing until its plugin is back.
    if (!ownerHere) return yield* skipped(TriggersMessages.text("note.ownerGone"))
    // Too late for what it does with a time Daive could not keep: missed, nothing starts.
    if (due !== null && !due.run) {
      return yield* skipped(
        ClockMessages.text("late.tooLate", {
          why: due.why,
          at: due.at,
          minutes: Math.max(0, Math.round(due.lateMinutes)),
        }),
      )
    }
    // Its action is not known now: nothing can be planned.
    if (standing === "unknown" || (standing === "shadow" && sight === null)) {
      return yield* skipped(TriggersMessages.text("note.actionUnknown"))
    }
    if (due !== null) return yield* fireDue(fired, rule, event, standing, sight, due.at, skipped)
    if (standing === "shadow") return yield* fireDry(firing, rule, event, skipped)
    let asks: Text | null =
      standing === "ask"
        ? TriggersMessages.text("note.asks", { rule: nameOf(rule) })
        : standing === "changed"
          ? TriggersMessages.text("note.changed")
          : null
    if (asks === null) {
      // Allowed before Daive kept what I saw: what it sees now is adopted as what I saw.
      if (rule.allowed?.saw === null && sight !== null) {
        yield* rules.adopt(rule.owner, rule.id, sight)
      }
      const guard = (yield* preferences.get).automations
      if (firing.depth > guard.depth) {
        return yield* skipped(TriggersMessages.text("note.depth", { depth: guard.depth }))
      }
      if (root !== null) {
        const count = launchedFor(held, rule, root)
        if (count >= guard.perRun) {
          return yield* skipped(TriggersMessages.text("note.perRun", { count }))
        }
      }
      if (target !== null) {
        const live = yield* liveOn(rule, target)
        if (live !== undefined) {
          if (gathered !== null) return
          return yield* skipped(TriggersMessages.text("note.busy"), live.id)
        }
      }
      const today = launchedOn(held, rule, dayOf(now), dayOf)
      if (today >= (rule.perDay ?? guard.perRuleDay)) {
        asks = TriggersMessages.text("note.capReached", { count: today })
      }
    }
    const waiting = waitingOfRule((yield* runsNow).values(), ruleKeyOf(rule))
    if (waiting >= RULE_RUNS_WAITING) {
      return yield* skipped(TriggersMessages.text("note.crowded", { count: waiting }))
    }
    // An event with no target happened in a run, perhaps: what it launches goes in its workspace.
    const workspace = yield* workspaceOf(rule, event, target)
    yield* launchFiring(firing, rule, event, workspace, asks)
  })

  /**
   * One event: a firing for each rule that fires on it, held for each that gathers, then the reading
   * goes past it.
   */
  const read = (event: DaiveEvent) =>
    Effect.gen(function* () {
      const matching = (yield* rules.list).filter((rule) => ruleMatches(rule, event))
      const gathers = matching.filter((rule) => rule.gather !== undefined)
      const firing = matching.filter((rule) => rule.gather === undefined)
      for (const rule of firing) {
        // At the start, its owner and its action's plugin may not be loaded yet: the event waits
        // for them, not skipped. Waited for outside the lock: a plugin's launch alone, made while
        // it loads, is never held behind it.
        const here = yield* owners.here(rule.owner)
        if (here) yield* untilKnown(rule.subject)
        yield* oneAlone(fire(rule, event, here))
      }
      // Held and gone past in one write; never while what is held fires.
      if (gathers.length > 0) return yield* oneAlone(rules.hold(gathers, event))
      yield* rules.advance(cursorOf(event), firing.length > 0)
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.flatMap(loggable(cause), (scrubbed) =>
          Effect.logError("An event could not be read by the firing engine", scrubbed),
        ),
      ),
    )

  /** The actions the catalog has had since the engine opened: one gone since is not waited for. */
  const hadSinceOpened = new Set<string>()
  yield* actionsNow.changes.pipe(
    Stream.runForEach((snapshot) =>
      Effect.sync(() => {
        for (const one of [...snapshot.launchables, ...snapshot.unlisted]) {
          hadSinceOpened.add(subjectKey(one.subject))
        }
      }),
    ),
    Effect.forkScoped,
  )

  /**
   * Waits until the action `subject` is known to the catalog, as the queue's gate waits for the
   * kinds: `READY_WITHIN_MS` from the start at most, and not at all when its plugin went away.
   */
  const untilKnown = (subject: Rule["subject"]) =>
    Effect.gen(function* () {
      const left = openedAt + READY_WITHIN_MS - (yield* Clock.currentTimeMillis)
      if (left <= 0 || hadSinceOpened.has(subjectKey(subject))) return
      yield* actionsNow.get(subject).pipe(
        Effect.flatMap((found) => (found === null ? Effect.fail("unknown" as const) : Effect.void)),
        Effect.retry(Schedule.spaced("250 millis")),
        Effect.timeoutOption(left),
        Effect.ignore,
      )
    })

  /**
   * A firing kept before its launch whose launch a stop cut (`launching`), or one of an older home
   * that waited for my go-ahead (`setAside`), launched now, once its action is known: its run waits
   * for my go-ahead when it did (`asks`). Skipped when its rule or its event is gone.
   */
  const relaunch = (firing: Firing, asks: (rule: Rule) => Text | null, shadow = false) =>
    Effect.gen(function* () {
      const rule = ruleIn(yield* rules.list, firing.owner, firing.rule)
      if (rule !== undefined) yield* untilKnown(rule.subject)
      const event = yield* events.get(firing.event.id)
      yield* oneAlone(
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const skipped = (key: "note.ruleGone" | "note.eventGone") =>
            rules.keep(settledFiring(firing, "skipped", now, { note: TriggersMessages.text(key) }))
          if (rule === undefined) return yield* skipped("note.ruleGone")
          if (event === undefined) return yield* skipped("note.eventGone")
          const workspace = yield* workspaceOf(rule, event, firing.target)
          // What would start alone is judged again on my yes and its action of now: turned back
          // to asking first, or changed meanwhile, its run waits for my go-ahead (S1).
          // A dry run stays one, and never waits for my go-ahead.
          if (shadow) {
            return yield* launchFiring(firing, rule, event, workspace, null, true, true, true)
          }
          const given = asks(rule)
          const held = given ?? whyNotAlone(rule, yield* actionsNow.get(rule.subject))
          yield* launchFiring(firing, rule, event, workspace, held, true)
        }),
      )
    })

  const asksFirst = (rule: Rule) => TriggersMessages.text("note.asks", { rule: nameOf(rule) })

  // What a stop cut between the firing of what a rule held and the end of its holding, before
  // anything is held on top of it: fired, it is held no more; its launch made no run, it never
  // fired, and does when it is looked at.
  for (const held of yield* rules.gathering) {
    const rule = { owner: held.owner, id: held.rule }
    const id = firingIdOf(rule, held.last.id)
    const firing = (yield* rules.firings).find((one) => one.id === id)
    if (firing === undefined) continue
    const made = (yield* runsNow).has(ruleRunIdOf(ruleKeyOf(rule), held.last.id))
    yield* firing.status === "launching" && !made ? rules.takeBack(id) : rules.letGo(held)
  }

  // What a stop cut, launched again (its run, if it was made, is given back: one run); then what
  // an older home left waiting for my go-ahead, as runs that wait for it.
  yield* Effect.gen(function* () {
    const cut = (yield* rules.firings).filter((one) => one.status === "launching")
    for (const firing of cut) {
      yield* relaunch(
        firing,
        (rule) => (firing.mode === "alone" ? null : (firing.note ?? asksFirst(rule))),
        firing.mode === "shadow",
      )
    }
    for (const firing of yield* rules.setAside) {
      yield* relaunch(firing, (rule) =>
        firing.mode === "alone" &&
        firing.note !== null &&
        "key" in firing.note &&
        KEPT_NOTES.has(firing.note.key)
          ? firing.note
          : asksFirst(rule),
      )
    }
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.flatMap(loggable(cause), (scrubbed) =>
        Effect.logError("A firing kept from before could not be launched", scrubbed),
      ),
    ),
    Effect.forkScoped,
  )

  // The last event kept when the engine opens: until it is read, a burst may not be whole.
  const newest = (yield* events.view({ limit: 1 })).events[0]
  const caughtUp = yield* Deferred.make<void>()
  if (newest === undefined || newest.at <= from.at) yield* Deferred.succeed(caughtUp, undefined)
  yield* events.follow(from).pipe(
    Stream.runForEach((event) =>
      Effect.andThen(
        read(event),
        event.id === newest?.id ? Deferred.succeed(caughtUp, undefined) : Effect.void,
      ),
    ),
    Effect.forkScoped,
  )

  /**
   * A run under way that keeps `rule` from firing what it holds on `target`: one of its action
   * there; for events about no entity, one the rule itself launched.
   */
  const holdsBack = (rule: Rule, target: EntityRef | null) =>
    target !== null
      ? Effect.map(liveOn(rule, target), (live) => live !== undefined)
      : Effect.map(runsNow, (all) => {
          const before = ruleRunsBefore(all.values(), ruleKeyOf(rule))
          return before.underWay !== null || before.waitingForMe.length > 0
        })

  /**
   * What `given` holds, fired once with its last event, unless an event came meanwhile that puts it
   * off, or a run of its action is under way there. Fired or skipped, it is held no more.
   */
  const fireGathered = (given: HeldEvents) =>
    Effect.gen(function* () {
      const here = yield* owners.here(given.owner)
      const known = ruleIn(yield* rules.list, given.owner, given.rule)
      if (here && known !== undefined) yield* untilKnown(known.subject)
      yield* oneAlone(
        Effect.gen(function* () {
          const rule = ruleIn(yield* rules.list, given.owner, given.rule)
          const held = heldIn(yield* rules.gathering, given)
          if (rule === undefined || held === undefined) return
          if (dueAtOf(rule.gather, held) > (yield* Clock.currentTimeMillis)) return
          if (yield* holdsBack(rule, held.target)) return
          const event = yield* events.get(held.last.id)
          if (event === undefined) yield* fireGone(rule, held)
          // One of them came from outside: what the run reads does, whatever the last one was.
          else yield* fire(rule, held.outside ? { ...event, trust: "outside" } : event, here, held)
          const id = firingIdOf(rule, held.last.id)
          if ((yield* rules.firings).some((one) => one.id === id)) yield* rules.letGo(held)
        }),
      )
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.flatMap(loggable(cause), (scrubbed) =>
          Effect.logError("What a rule gathered could not be fired", scrubbed),
        ),
      ),
    )

  /** What `rule` held, its last event no longer kept: skipped, saying so. */
  const fireGone = (rule: Rule, held: HeldEvents) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      yield* rules.keep({
        id: firingIdOf(rule, held.last.id),
        owner: rule.owner,
        rule: rule.id,
        ruleName: rule.name,
        event: held.last,
        target: held.target,
        root: null,
        depth: 1,
        subject: rule.subject,
        mode: "ask",
        status: "skipped",
        run: null,
        note: TriggersMessages.text("note.eventGone"),
        gathered: held.count,
        at: now,
        settledAt: now,
      })
    })

  // What is held is looked at when it is due, on the core's clock (a machine that slept fires as it
  // wakes), and each time an event is held, a rule is saved or a run moves: one may have ended.
  const toLook = yield* Queue.sliding<void>(1)
  yield* Effect.forEach(
    [rules.gatheringChanges, rules.changes, SubscriptionRef.changes(store.runs)],
    (changes: Stream.Stream<unknown>) =>
      changes.pipe(
        Stream.runForEach(() => Queue.offer(toLook, undefined)),
        Effect.forkScoped,
      ),
    { discard: true },
  )
  yield* Effect.gen(function* () {
    yield* Deferred.await(caughtUp)
    for (;;) {
      const now = yield* Clock.currentTimeMillis
      let next: number | null = null
      for (const held of yield* rules.gathering) {
        const rule = ruleIn(yield* rules.list, held.owner, held.rule)
        if (rule === undefined) continue
        const at = dueAtOf(rule.gather, held)
        if (at <= now) yield* fireGathered(held)
        else next = Math.min(next ?? at, at)
      }
      const told = Queue.take(toLook)
      yield* next === null ? told : Effect.raceFirst(clock.sleepUntil(next), told)
    }
  }).pipe(Effect.forkScoped)

  /**
   * A rule that starts at a time, which I let start alone, whose runs started alone failed
   * `FAILURES_BEFORE_FALL_BACK` times in a row since my yes, asks first again (`Rules.fallBack`):
   * its next due time waits for my go-ahead. Told once (`automation.fellBack`); my yes again
   * (`AllowAlone`) clears it, and what is told of it is read.
   */
  const fellBackTold = new Set<string>()
  yield* Stream.zipLatest(rules.changes, SubscriptionRef.changes(store.runs)).pipe(
    Stream.runForEach(([all, held]) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        // Cleared by my yes, or gone: what told it is read.
        const keys = new Set(all.map(ruleKeyOf))
        for (const key of [...fellBackTold]) {
          if (keys.has(key)) continue
          fellBackTold.delete(key)
          yield* notices.ended(fellBackNoticeKey(key), AUTOMATION_FELL_BACK_KIND)
        }
        for (const rule of all) {
          const key = ruleKeyOf(rule)
          if ((rule.fellBack ?? null) !== null) fellBackTold.add(key)
          else if (fellBackTold.delete(key)) {
            yield* notices.ended(fellBackNoticeKey(key), AUTOMATION_FELL_BACK_KIND)
          }
          if (rule.allowed === null) continue
          const run = fellBackRunOf(rule, held.values())
          if (run === null) continue
          if (yield* rules.fallBack(rule.owner, rule.id, rule.allowed.at, { at: now, run })) {
            fellBackTold.add(key)
            yield* notices.notify(fellBackNoticeOf(key, nameOf(rule)))
          }
        }
      }),
    ),
    Effect.catchCause((cause) =>
      Effect.flatMap(loggable(cause), (scrubbed) =>
        Effect.logError("A rule's failures could not be counted", scrubbed),
      ),
    ),
    Effect.forkScoped,
  )

  const launchFor = Effect.fn("triggers.TriggerEngine.launchFor")(function* (
    plugin: string,
    launch: TriggerLaunch,
  ) {
    return yield* oneAlone(
      Effect.gen(function* () {
        const guard = (yield* preferences.get).automations
        const now = yield* Clock.currentTimeMillis
        const today = triggeredOn(
          (yield* runsNow).values(),
          triggerKeyOf(plugin, launch.trigger),
          dayOf(now),
          dayOf,
        )
        // Past the cap of its day, it waits for my go-ahead, as a rule's run does.
        const asks =
          today >= guard.perRuleDay
            ? TriggersMessages.text("note.capReached", { count: today })
            : null
        return yield* launcher.launchByTrigger(plugin, launch, asks)
      }),
    )
  })

  /** How many places what started alone takes now, as the gate counts them. */
  const aloneWorking = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const state = gateStateOf(yield* runsNow, new Set(), [], yield* preferences.get, now)
    return workingOf(state.runs).alone
  })

  const resumeFor = Effect.fn("triggers.TriggerEngine.resumeFor")(function* (id: string) {
    return yield* oneAlone(
      Effect.gen(function* () {
        // A run I am not behind is held, a step of one too: it holds its parent's grant, narrowed.
        if ((yield* store.get(id)).grant.behind !== "me") {
          const held = (message: Text) => new Refused({ message })
          const guard = (yield* preferences.get).automations
          if (aloneHeldUntil(guard, yield* Clock.currentTimeMillis) !== null) {
            return yield* held(TriggersMessages.text("note.paused"))
          }
          const alone = yield* aloneWorking
          if (alone >= guard.atOnce) {
            return yield* held(TriggersMessages.text("note.atOnce", { count: alone }))
          }
        }
        return yield* launcher.resume(id, { byPlugin: true })
      }),
    )
  })

  const forget = Effect.fn("triggers.TriggerEngine.forget")(function* (owner: string) {
    const left = yield* rules.list
    const ids = orphanedRuns((yield* runsNow).values(), owner, left)
    const why = TriggersMessages.text("note.ruleDeleted")
    yield* Effect.forEach(ids, (one) => launcher.cancelQueued(one, why), { discard: true })
  })

  const withdraw = Effect.fn("triggers.TriggerEngine.withdraw")(function* (
    owner: string,
    ids: ReadonlyArray<string>,
  ) {
    const all = yield* runsNow
    const theirs = (one: string) => {
      const run = all.get(one)
      return run !== undefined && isQueuedOfOwner(run, owner)
    }
    if (!ids.every(theirs)) {
      return yield* new Refused({ message: TriggersMessages.text("refused.notTheirs") })
    }
    const why = TriggersMessages.text("note.withdrawn")
    yield* Effect.forEach(ids, (one) => launcher.cancelQueued(one, why), { discard: true })
  })

  /** The rule `id` of `owner`, or refused as gone. */
  const ruleNow = (owner: string, id: string) =>
    Effect.flatMap(rules.list, (all) => {
      const found = ruleIn(all, owner, id)
      return found === undefined
        ? Effect.fail(new Refused({ message: TriggersMessages.text("release.ruleGone") }))
        : Effect.succeed(found)
    })

  /** How many writes the dry run `id` and its steps held: none when it cannot be read. */
  const heldBy = (id: string) =>
    Stream.runHead(runs.wouldDos(id)).pipe(
      Effect.map((found) =>
        Option.match(found, {
          onNone: () => 0,
          onSome: (held) => held.items.length + held.dropped,
        }),
      ),
      Effect.orElseSucceed(() => 0),
    )

  const dryRuns = Effect.fn("triggers.TriggerEngine.dryRuns")(function* (
    owner: string,
    id: string,
  ) {
    const rule = yield* ruleNow(owner, id)
    const all = dryRunsOfRule((yield* runsNow).values(), ruleKeyOf(rule))
    const counts = yield* Effect.forEach(all, (run) => heldBy(run.id), { concurrency: 8 })
    const result: DryRuns = {
      runs: all.slice(0, DRY_RUNS_SHOWN).map((run, i) => ({
        run: summaryOf(run),
        held: counts[i] ?? 0,
      })),
      total: all.length,
      held: counts.reduce((sum, one) => sum + one, 0),
      failed: all.filter((run) => run.status === "failed").length,
      costUsd: all.reduce((sum, run) => sum + (run.usage?.costUsd ?? 0), 0),
      unseen: rule.shadow == null ? 0 : unseenDryRuns(all, rule.shadow.seenAt),
    }
    return result
  })

  const dryRunAgain = Effect.fn("triggers.TriggerEngine.dryRunAgain")(function* (
    owner: string,
    id: string,
  ) {
    const rule = yield* rules.dryRunAgain(owner, id)
    // A run of it that waits for my go-ahead: my Approve now launches it as a dry run.
    const key = ruleKeyOf(rule)
    const waiting = [...(yield* runsNow).values()].filter(
      (run) =>
        run.launchedBy._tag === "Rule" &&
        run.launchedBy.rule === key &&
        run.status === "queued" &&
        run.hold?.approval === true,
    )
    yield* Effect.forEach(waiting, (run) => launcher.dryRunQueued(run.id), { discard: true })
  })

  const backtest = Effect.fn("triggers.TriggerEngine.backtest")(function* (spec: RuleSpec) {
    const now = yield* Clock.currentTimeMillis
    const asked = now - BACKTEST_DAYS * DAY
    const kept = yield* events.since(asked, spec.schedule === undefined ? spec.on : [])
    const guard = (yield* preferences.get).automations
    return backtestOf(spec, kept.events, {
      from: Math.max(asked, kept.keptFrom),
      cut: kept.keptFrom > asked,
      guard,
      dayOf,
    })
  })

  const dryRunOn = Effect.fn("triggers.TriggerEngine.dryRunOn")(function* (
    owner: string,
    id: string,
    eventId: string,
  ) {
    const refused = (message: Text) => new LaunchRefused({ needs: [], message })
    const rule = ruleIn(yield* rules.list, owner, id)
    if (rule === undefined) return yield* refused(TriggersMessages.text("release.ruleGone"))
    const event = yield* events.get(eventId)
    if (event === undefined) return yield* refused(TriggersMessages.text("note.eventGone"))
    const target = event.entity ?? null
    // Mine, a dry run, and no firing: the rule's own firing of this event, if it comes, is apart.
    return yield* launcher.launchByRule(rule, {
      event: event.id,
      depth: (event.scope?.depth ?? 0) + 1,
      target,
      workspace: yield* workspaceOf(rule, event, target),
      outside: event.trust === "outside",
      inputs: inputsFromEvent(rule, event.data),
      released: true,
      shadow: true,
    })
  })

  return TriggerEngine.of({
    launchFor,
    resumeFor,
    forget,
    withdraw,
    dryRuns,
    dryRunAgain,
    backtest,
    dryRunOn,
  })
})
