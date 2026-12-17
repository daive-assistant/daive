import {
  cursorOf,
  type DaiveEvent,
  type EntityRef,
  type Firing,
  firingIdOf,
  isRunUnderWay,
  Refused,
  type Rule,
  ruleKeyOf,
  ruleMatches,
  subjectKey,
  TriggersMessages,
} from "@daive/sdk/contracts"
import { calendarDayOf } from "@daive/sdk/i18n"
import { Clock, Context, Effect, Layer, Option, Semaphore, Stream, SubscriptionRef } from "effect"
import { Events } from "../../events/index.ts"
import { isLaunchedAlone, Launcher, RunStore, Runs } from "../../runs/index.ts"
import { Preferences } from "../../settings/index.ts"
import {
  heldBackOf,
  launchedAlone,
  launchedFor,
  launchedOn,
  settledFiring,
} from "../domain/rules.ts"
import { Rules } from "./Rules.ts"

/** The calendar day of a moment, in the machine's time zone: the cap per rule counts by it. */
const dayOf = (at: number): string => calendarDayOf(at)

/**
 * The one firing engine, for as long as the core runs. It reads every event from where it stopped
 * and, for each rule that fires on it (`ruleMatches`: never on what Daive itself made happen), keeps
 * a firing once (a rule fires once per event, across restarts):
 * - a rule in `queue` (what a new rule does) waits for my go-ahead;
 * - a rule in `auto` launches its action alone on the event's entity (attended: a rule I saved),
 *   unless a guardrail of Settings › Automations holds it: the pause, the cap of the day and the
 *   cap of the runs launched alone at once let it wait for me; the depth of the chain, the cap of
 *   its run's tree and the same action already there on the target skip it. A launch whose plan
 *   needs me waits for me.
 * The core's own rules wait in the same queue as a plugin's: the Automations page drains both.
 *
 * `release` is my go-ahead to a firing that waits (`RunQueuedFiring`): its rule, as it is now,
 * launches on its event, attended and released by me; the guardrails that held it back do not
 * hold me.
 */
export class TriggerEngine extends Context.Service<
  TriggerEngine,
  {
    /** Launches the firing `id` that waits, on my go-ahead; refused with why it cannot. */
    readonly release: (id: string) => Effect.Effect<{ readonly run: string }, Refused>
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
    launchedAlone(all.values(), isLaunchedAlone),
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

  const fire = Effect.fn("triggers.TriggerEngine.fire")(function* (rule: Rule, event: DaiveEvent) {
    const id = firingIdOf(rule, event.id)
    const held = yield* rules.firings
    // Fired already: read again after a restart.
    if (held.some((one) => one.id === id)) return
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
      mode: rule.mode,
      status: "launching",
      run: null,
      note: null,
      at: now,
      settledAt: now,
    }
    const kept = (status: "queued" | "skipped", more: Parameters<typeof settledFiring>[3] = {}) =>
      rules.keep(settledFiring(firing, status, now, more))
    if (rule.mode === "queue") return yield* kept("queued")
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
        const launched = yield* Effect.result(
          launcher.launchByRule(rule, {
            event: event.id,
            depth: firing.depth,
            target,
            workspace,
            outside: event.trust === "outside",
          }),
        )
        const at = yield* Clock.currentTimeMillis
        yield* rules.settle(id, (one) =>
          launched._tag === "Success"
            ? settledFiring(one, "launched", at, { run: launched.success.id })
            : settledFiring(one, "queued", at, { note: heldBackOf(launched.failure) }),
        )
      }),
    )
  })

  /** One event: a firing for each rule that fires on it, then the reading goes past it. */
  const read = (event: DaiveEvent) =>
    Effect.gen(function* () {
      const firing = (yield* rules.list).filter((rule) => ruleMatches(rule, event))
      for (const rule of firing) yield* fire(rule, event)
      yield* rules.advance(cursorOf(event), firing.length > 0)
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.logError("An event could not be read by the firing engine", cause),
      ),
    )

  yield* events.follow(from).pipe(Stream.runForEach(read), Effect.forkScoped)

  const refused = (
    key: "release.gone" | "release.notWaiting" | "release.ruleGone" | "release.eventGone",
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
            const launched = yield* Effect.result(
              launcher.launchByRule(rule, {
                event: firing.event.id,
                depth: firing.depth,
                target: firing.target,
                workspace,
                outside: event.trust === "outside",
                released: true,
              }),
            )
            if (launched._tag === "Failure") {
              yield* rules.settle(id, ({ released: _, ...one }) => ({ ...one, status: "queued" }))
              return yield* new Refused({ message: launched.failure.message })
            }
            const at = yield* Clock.currentTimeMillis
            yield* rules.settle(id, (one) => ({
              ...settledFiring(one, "launched", at, { run: launched.success.id, note: null }),
              subject: rule.subject,
              released: true,
            }))
            return { run: launched.success.id }
          }),
        )
      }),
    )
  })

  return TriggerEngine.of({ release })
})
