import {
  aloneHeldUntil,
  aloneSightOf,
  cursorOf,
  type DaiveEvent,
  type EntityRef,
  type Firing,
  firingIdOf,
  isRunUnderWay,
  LaunchRefused,
  Refused,
  type Rule,
  type Run,
  type RunSummary,
  ruleKeyOf,
  ruleMatches,
  standingOf,
  subjectKey,
  type Text,
  TriggersMessages,
} from "@daive/sdk/contracts"
import { calendarDayOf } from "@daive/sdk/i18n"
import type { TriggerLaunch } from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Events } from "../../events/index.ts"
import { Redactor } from "../../platform/index.ts"
import { Launcher, RunStore, Runs, startedAlone, triggerKeyOf } from "../../runs/index.ts"
import { Preferences } from "../../settings/index.ts"
import {
  heldBackOf,
  launchedAlone,
  launchedFor,
  launchedOn,
  settledFiring,
  triggeredOn,
} from "../domain/rules.ts"
import { ActionsNow } from "../ports/ActionsNow.ts"
import { Rules } from "./Rules.ts"

/** The calendar day of a moment, in the machine's time zone: the cap of a day counts by it. */
const dayOf = (at: number): string => calendarDayOf(at)

/**
 * The one firing engine, for as long as the core runs. It reads every event from where it stopped
 * and, for each rule that fires on it (`ruleMatches`: never on what Daive itself made happen), keeps
 * a firing once (a rule fires once per event, across restarts):
 * - a rule that asks first (what a new rule does) waits for my go-ahead;
 * - a rule I let start alone, whoever owns it, is judged on what it would start alone now (its
 *   action of this moment, `ActionsNow`): changed since my yes, or its action unknown, it waits
 *   for me, saying why; as I saw it, it launches its action alone on
 *   the event's entity (the rule behind it), unless a guardrail of Settings › Automations
 *   holds it: the pause, the cap of the day and the cap of the runs launched alone at once let it
 *   wait for me; the depth of the chain, the cap of its run's tree and the same action already
 *   there on the target (checked again with the launch) skip it. A launch whose plan needs me
 *   waits for me, and so does one that failed on a defect.
 * The core's own rules wait in the same queue as a plugin's: the Automations page drains both.
 *
 * `launchFor` is what a plugin launches alone, with no rule (its `Triggers` facet): held to the
 * same pause and to the same caps of the day (its trigger's, counted as a rule's) and at once,
 * which counts the rules' runs and the triggers' together. Nothing waits for me there: what they
 * hold back is refused to the plugin, with why.
 *
 * `resumeFor` is the core's Resume a plugin asks for (its `Runs` facet): a run I am not behind
 * (`Grant.behind`), a step of one too, goes on only within the same pause and cap at once, refused
 * with why otherwise.
 * Whoever launched it, its body is entered with nobody behind it: the plugin's gesture is not mine.
 * My own Resume (`ResumeRun`) is not held.
 *
 * `release` is my go-ahead to a firing that waits (`RunQueuedFiring`): its rule, as it is now,
 * launches on its event as a launch of mine, released by me; the guardrails that held it back do not
 * hold me, but a rule I turned off launches nothing.
 */
export class TriggerEngine extends Context.Service<
  TriggerEngine,
  {
    /** Launches the firing `id` that waits, on my go-ahead; refused with why it cannot. */
    readonly release: (id: string) => Effect.Effect<{ readonly run: string }, Refused>
    /** Launches `launch` of the plugin `plugin` alone; refused with the guardrail that holds it. */
    readonly launchFor: (plugin: string, launch: TriggerLaunch) => Effect.Effect<Run, LaunchRefused>
    /** The core's Resume of the run `id`, asked by a plugin; refused with the guardrail that holds it. */
    readonly resumeFor: (id: string) => Effect.Effect<RunSummary, Refused>
  }
>()("@daive/core/server/triggers/TriggerEngine") {
  static readonly layer = Layer.effect(
    TriggerEngine,
    Effect.suspend(() => make),
  )
}

const make = Effect.gen(function* () {
  const rules = yield* Rules
  const events = yield* Events
  const launcher = yield* Launcher
  const runs = yield* Runs
  const preferences = yield* Preferences
  const store = yield* RunStore
  const redactor = yield* Redactor
  const actionsNow = yield* ActionsNow

  /** A cause as the log may keep it: scrubbed of the vault's secrets. */
  const loggable = (cause: Cause.Cause<unknown>) =>
    Effect.map(redactor.scrubber, (scrub) => scrub(Cause.pretty(cause)))

  // A launch a stop cut: settled launched when its run was made (it is the run launched for its
  // rule and event), else it waits for me. Never launched twice.
  yield* rules.recover((firing) =>
    Effect.map(SubscriptionRef.get(store.runs), (all) => {
      const rule = ruleKeyOf({ owner: firing.owner, id: firing.rule })
      for (const run of all.values()) {
        const by = run.launchedBy
        if (by._tag === "Rule" && by.rule === rule && by.event === firing.event.id) return run.id
      }
      return null
    }),
  )
  // Where the reading starts: where it stopped, or now on the very first start.
  const from = (yield* rules.readUpTo) ?? { at: yield* Clock.currentTimeMillis, id: "" }

  /** A run of `rule`'s action on `target` that is not over, if one is. */
  const liveOn = (rule: Rule, target: EntityRef) =>
    Stream.runHead(runs.changes({ subject: subjectKey(rule.subject), target, limit: 20 })).pipe(
      Effect.map((found) =>
        Option.getOrElse(found, () => []).find(
          (run) =>
            subjectKey(run.subject) === subjectKey(rule.subject) && isRunUnderWay(run.status),
        ),
      ),
    )

  /** How many runs launched alone are under way now. */
  const aloneUnderWay = Effect.map(SubscriptionRef.get(store.runs), (all) =>
    launchedAlone(all.values(), startedAlone),
  )

  /**
   * Where a firing on no target runs: the workspace of the run its event happened in, else the
   * rule's own (`RuleSpec.workspace`), else none (it waits for me).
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
   * at the same moment never both take the last place under a cap.
   */
  const oneAlone = (yield* Semaphore.make(1)).withPermits(1)

  const fire = Effect.fn("triggers.TriggerEngine.fire")(function* (given: Rule, event: DaiveEvent) {
    const id = firingIdOf(given, event.id)
    const held = yield* rules.firings
    // Fired already: read again after a restart.
    if (held.some((one) => one.id === id)) return
    // Read again under the lock: "Asks me first" chosen meanwhile holds what has not left yet.
    const rule =
      (yield* rules.list).find((one) => one.owner === given.owner && one.id === given.id) ?? given
    const sight = aloneSightOf(rule, yield* actionsNow.get(rule.subject))
    const standing = standingOf(rule.allowed, sight)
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
      mode: standing === "alone" ? "alone" : "ask",
      status: "launching",
      run: null,
      note: null,
      at: now,
      settledAt: now,
    }
    const kept = (status: "queued" | "skipped", more: Parameters<typeof settledFiring>[3] = {}) =>
      rules.keep(settledFiring(firing, status, now, more))
    if (standing === "ask") return yield* kept("queued")
    if (standing === "unknown") {
      return yield* kept("queued", { note: TriggersMessages.text("note.actionUnknown") })
    }
    if (standing === "changed") {
      return yield* kept("queued", { note: TriggersMessages.text("note.changed") })
    }
    // Allowed before Daive kept what I saw: what it sees now is adopted as what I saw.
    if (rule.allowed?.saw === null && sight !== null) {
      yield* rules.adopt(rule.owner, rule.id, sight)
    }
    const guard = (yield* preferences.get).automations
    if (guard.paused) return yield* kept("queued", { note: TriggersMessages.text("note.paused") })
    if (firing.depth > guard.depth) {
      return yield* kept("skipped", {
        note: TriggersMessages.text("note.depth", { depth: guard.depth }),
      })
    }
    if (root !== null) {
      const count = launchedFor(held, rule, root)
      if (count >= guard.perRun) {
        return yield* kept("skipped", { note: TriggersMessages.text("note.perRun", { count }) })
      }
    }
    if (target !== null) {
      const live = yield* liveOn(rule, target)
      if (live !== undefined) {
        return yield* kept("skipped", { run: live.id, note: TriggersMessages.text("note.busy") })
      }
    }
    const today = launchedOn(held, rule, dayOf(now), dayOf)
    if (today >= guard.perRuleDay) {
      return yield* kept("queued", {
        note: TriggersMessages.text("note.capReached", { count: today }),
      })
    }
    const alone = yield* aloneUnderWay
    if (alone >= guard.atOnce) {
      return yield* kept("queued", { note: TriggersMessages.text("note.atOnce", { count: alone }) })
    }
    // An event with no target happened in a run, perhaps: what it launches goes in its workspace.
    const workspace = yield* workspaceOf(rule, event, target)
    // Kept before it launches, launched and settled in one go: nothing stops it in between, and a
    // stop of Daive in between finds it launching, and its run when there is one (`recover`).
    yield* Effect.uninterruptible(
      Effect.gen(function* () {
        yield* rules.keep(firing)
        const launched = yield* Effect.exit(
          launcher.launchByRule(rule, {
            event: event.id,
            depth: firing.depth,
            target,
            workspace,
            outside: event.trust === "outside",
            // Checked again with the launch: a run of mine started meanwhile is not doubled.
            notTwice: true,
          }),
        )
        const at = yield* Clock.currentTimeMillis
        if (Exit.isSuccess(launched)) {
          return yield* rules.settle(id, (one) =>
            settledFiring(one, "launched", at, { run: launched.value.id }),
          )
        }
        const failure = Option.getOrUndefined(Exit.findErrorOption(launched))
        if (failure === undefined) {
          // A defect of the launch: it waits for me, with why, rather than launching until a restart.
          yield* Effect.logError("A rule could not be launched", yield* loggable(launched.cause))
          return yield* rules.settle(id, (one) =>
            settledFiring(one, "queued", at, { note: TriggersMessages.text("note.launchFailed") }),
          )
        }
        // The same action started there meanwhile: skipped, as the check above does.
        const busy = target === null ? undefined : yield* liveOn(rule, target)
        yield* rules.settle(id, (one) =>
          busy !== undefined && failure.needs.some((need) => need._tag === "Busy")
            ? settledFiring(one, "skipped", at, {
                run: busy.id,
                note: TriggersMessages.text("note.busy"),
              })
            : settledFiring(one, "queued", at, { note: heldBackOf(failure) }),
        )
      }),
    )
  })

  /** One event: a firing for each rule that fires on it, then the reading goes past it. */
  const read = (event: DaiveEvent) =>
    Effect.gen(function* () {
      const firing = (yield* rules.list).filter((rule) => ruleMatches(rule, event))
      for (const rule of firing) yield* oneAlone(fire(rule, event))
      yield* rules.advance(cursorOf(event), firing.length > 0)
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.flatMap(loggable(cause), (scrubbed) =>
          Effect.logError("An event could not be read by the firing engine", scrubbed),
        ),
      ),
    )

  yield* events.follow(from).pipe(Stream.runForEach(read), Effect.forkScoped)

  const refused = (
    key:
      | "release.gone"
      | "release.notWaiting"
      | "release.ruleGone"
      | "release.ruleOff"
      | "release.eventGone",
  ) => new Refused({ message: TriggersMessages.text(key) })

  // One go-ahead at a time: two clicks never launch a firing twice.
  const releasing = yield* Semaphore.make(1)
  const release = Effect.fn("triggers.TriggerEngine.release")(function* (id: string) {
    return yield* releasing.withPermits(1)(
      Effect.gen(function* () {
        const firing = (yield* rules.firings).find((one) => one.id === id)
        if (firing === undefined) return yield* refused("release.gone")
        if (firing.status !== "queued") return yield* refused("release.notWaiting")
        const rule = (yield* rules.list).find(
          (one) => one.owner === firing.owner && one.id === firing.rule,
        )
        if (rule === undefined) return yield* refused("release.ruleGone")
        // A rule I turned off since launches nothing, not even what it left waiting.
        if (!rule.enabled) return yield* refused("release.ruleOff")
        // What it launches receives the event: one no longer kept would reach it empty.
        const event = yield* events.get(firing.event.id)
        if (event === undefined) return yield* refused("release.eventGone")
        const workspace = yield* workspaceOf(rule, event, firing.target)
        // Kept as launching first, as the engine does: a stop in between leaves it waiting for me
        // again (`recover`), and a lost connection does not cut the launch from its settling.
        return yield* Effect.uninterruptible(
          Effect.gen(function* () {
            // `released` from now on: a restart that finds its run knows it was my go-ahead.
            yield* rules.settle(id, (one) => ({ ...one, status: "launching", released: true }))
            const launched = yield* Effect.exit(
              launcher.launchByRule(rule, {
                event: firing.event.id,
                depth: firing.depth,
                target: firing.target,
                workspace,
                outside: event.trust === "outside",
                released: true,
              }),
            )
            if (Exit.isFailure(launched)) {
              const failure = Option.getOrUndefined(Exit.findErrorOption(launched))
              // A defect: it waits for me again, with why, rather than launching until a restart.
              if (failure === undefined) {
                yield* Effect.logError(
                  "A firing could not be launched",
                  yield* loggable(launched.cause),
                )
              }
              const failed = TriggersMessages.text("note.launchFailed")
              yield* rules.settle(id, ({ released: _, ...one }) => ({
                ...one,
                status: "queued",
                ...(failure === undefined ? { note: failed } : {}),
              }))
              return yield* new Refused({ message: failure?.message ?? failed })
            }
            const at = yield* Clock.currentTimeMillis
            yield* rules.settle(id, (one) => ({
              ...settledFiring(one, "launched", at, { run: launched.value.id, note: null }),
              subject: rule.subject,
              released: true,
            }))
            return { run: launched.value.id }
          }),
        )
      }),
    )
  })

  const launchFor = Effect.fn("triggers.TriggerEngine.launchFor")(function* (
    plugin: string,
    launch: TriggerLaunch,
  ) {
    return yield* oneAlone(
      Effect.gen(function* () {
        const held = (message: Text) => new LaunchRefused({ needs: [], message })
        const guard = (yield* preferences.get).automations
        if (guard.paused) return yield* held(TriggersMessages.text("note.paused"))
        const now = yield* Clock.currentTimeMillis
        const today = triggeredOn(
          (yield* SubscriptionRef.get(store.runs)).values(),
          triggerKeyOf(plugin, launch.trigger),
          dayOf(now),
          dayOf,
        )
        if (today >= guard.perRuleDay) {
          return yield* held(TriggersMessages.text("note.capReached", { count: today }))
        }
        const alone = yield* aloneUnderWay
        if (alone >= guard.atOnce) {
          return yield* held(TriggersMessages.text("note.atOnce", { count: alone }))
        }
        return yield* launcher.launchByTrigger(plugin, launch)
      }),
    )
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
          const alone = yield* aloneUnderWay
          if (alone >= guard.atOnce) {
            return yield* held(TriggersMessages.text("note.atOnce", { count: alone }))
          }
        }
        return yield* launcher.resume(id, { byPlugin: true })
      }),
    )
  })

  return TriggerEngine.of({ release, launchFor, resumeFor })
})
