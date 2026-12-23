/**
 * The firing engine: a rule launches an action when an event happens; a firing is what came of
 * one event for one rule. The core keeps both, fires each rule once per event, and holds the
 * guardrails (Settings › Automations): a global pause, a cap per rule and day, a cap per run, a
 * depth, a cap on the runs launched alone at once.
 *
 * A rule is the person's: they write it on the Automations page (owner `core`), or a plugin saves
 * it for them from an editor of its own.
 */
import { Schema } from "effect"
import { Subject } from "../actions/Action.ts"
import { LatePolicy, When } from "../clock/When.ts"
import { type DaiveEvent, EventName } from "../events/Event.ts"
import { CORE_SOURCE } from "../notifications/Notification.ts"
import { AUTOMATIONS_PER_RULE_DAY } from "../settings/Settings.ts"
import { EntityRef } from "../store/Entity.ts"
import { Text } from "../values/Text.ts"
import { Value } from "../values/Value.ts"

/** The owner of the rules the person writes on the Automations page; a plugin's are its id. */
export const CORE_RULES_OWNER = CORE_SOURCE

/** A rule's id in its owner: words and dashes, such as `fix-ci` or `r-1a2b3c4d`. */
export const RULE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

/**
 * How a firing acted on its event: `ask`, its run waits in the queue for my go-ahead (what a new
 * rule does, and one past a guardrail that asks me); `alone`, its run goes in the queue to start
 * by itself, as I allowed (`Rule.allowed`); `shadow`, its run starts by itself as a dry run
 * (`Grant.shadow`), its writes held and shown, never sent (`Rule.shadow`). Either way the run has
 * the rule behind it (`Grant.behind: "rule"`) until I approve it, and still asks me before any
 * write toward the outside.
 */
export const RuleMode = Schema.Literals(["alone", "ask", "shadow"])
export type RuleMode = typeof RuleMode.Type

/** How a rule starts until I let it start alone: it asks first. */
export const DEFAULT_RULE_MODE: RuleMode = "ask"

/**
 * How a new rule starts (`RuleSpec.start`), read when it is created and never after: `shadow`, as
 * a dry run, on its own, until I let it go live; `ask`, it asks me first. Absent: `ask`.
 */
export const RuleStart = Schema.Literals(["shadow", "ask"])
export type RuleStart = typeof RuleStart.Type

/** A scalar an event's field is compared with: equal, or the rule does not fire. */
export const RuleScalar = Schema.Union([Schema.String, Schema.Number, Schema.Boolean])
export type RuleScalar = typeof RuleScalar.Type

/** The name of the event a rule's due time is: `core.clock.due`, its `data.rule` the rule's key. */
export const CLOCK_DUE_EVENT = `${CORE_SOURCE}.clock.due`

/**
 * When a rule starts at a time, and what it does with a time Daive could not keep (it was off, the
 * machine slept): run once if not too late, or skip. `notBefore`: nothing rings at or before this
 * moment (a pause that ends by itself, even when Daive was off then); absent or `null`, nothing
 * holds it. Not part of what I saw when I let it start alone (`AloneSight`): pausing asks nothing
 * again.
 */
export const OnSchedule = Schema.Struct({
  when: When,
  late: LatePolicy,
  notBefore: Schema.optionalKey(Schema.NullOr(Schema.Number)),
})
export type OnSchedule = typeof OnSchedule.Type

/** What I see of when a rule that starts at a time starts: its moment, never its pause. */
export const ScheduleSight = Schema.Struct({ when: When, late: LatePolicy })
export type ScheduleSight = typeof ScheduleSight.Type

/** The bounds of what a rule that gathers its events waits (`Gather`): 10 seconds to 1 hour. */
export const GATHER_MS = { min: 10_000, max: 3_600_000 } as const

const GatherMs = Schema.Int.check(
  Schema.isBetween({ minimum: GATHER_MS.min, maximum: GATHER_MS.max }),
)

/**
 * A rule on events that starts once for a burst of them: per target, once nothing more happened for
 * `quietMs`, or `atMostMs` after the first at the latest, and never while a run of its action is
 * under way there: what happens meanwhile is held, and starts one run after it. Events about no
 * entity are gathered by the workspace of the run they happened in.
 */
export const Gather = Schema.Struct({ quietMs: GatherMs, atMostMs: GatherMs }).check(
  Schema.makeFilter(
    ({ quietMs, atMostMs }) => quietMs <= atMostMs || "the quiet is never longer than the wait",
  ),
)
export type Gather = typeof Gather.Type

/** How a new rule waits once it gathers its events: a minute of quiet, 5 minutes at most. */
export const NEW_GATHER: Gather = { quietMs: 60_000, atMostMs: 300_000 }

/** How many times a day a rule with a cap of its own (`RuleSpec.perDay`) starts on its own. */
const PerDay = Schema.Int.check(
  Schema.isBetween({
    minimum: AUTOMATIONS_PER_RULE_DAY.min,
    maximum: AUTOMATIONS_PER_RULE_DAY.max,
  }),
)

/** What is saved of a rule. */
export const RuleSpec = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(RULE_ID_PATTERN)),
  /** Its name, as the person wrote it: shown on the Automations page and in its firings. */
  name: Schema.String,
  enabled: Schema.Boolean,
  /** The events it fires on, by name (`forge.merge_request.pipelineFailed`, `core.run.failed`). */
  on: Schema.Array(EventName),
  /** The scalar fields of the event's data and the value each must hold. */
  where: Schema.Record(Schema.String, RuleScalar),
  /**
   * Conditions for one of its events only, by the event's name: a rule on events of several kinds
   * holds each to fields of its own. Checked with `where`.
   */
  whereOn: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Record(Schema.String, RuleScalar)),
  ),
  /** What it launches, on the event's entity when the event has one, as the `target` role. */
  subject: Subject,
  /** Values by input name; the others come from the target and the defaults, as in a dialog. */
  inputs: Schema.Record(Schema.String, Value),
  /**
   * Inputs it takes from its event: the name of a field of the event's data, by input name. They
   * win over `inputs`; an event without that field leaves the input as if nothing were said here.
   * Never for a rule that starts at a time.
   */
  inputsFrom: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /**
   * Where it runs when its event happens to no entity and in no run: a workspace's id. Without
   * it, such a firing waits for me, its plan needing a place.
   */
  workspace: Schema.optionalKey(Schema.String),
  /**
   * The page of Daive where I edit it (`isDaivePage`), for a rule a plugin saved: the Automations
   * page links there, and does not edit it itself. Absent: shown without a link.
   */
  editor: Schema.optionalKey(Schema.String),
  /**
   * Starts at a time instead of on an event: `on` is [] and `where` is {}. Needs `workspace`. Two
   * of its runs never go at once: the one before still runs, a due time is skipped; it waits for my
   * go-ahead, the new due time takes its place.
   */
  schedule: Schema.optionalKey(OnSchedule),
  /**
   * Starts once for a burst of its events on a target (`Gather`), instead of once per event. Refused
   * with `schedule`.
   */
  gather: Schema.optionalKey(Gather),
  /**
   * Its own cap of a day, in place of the one of Settings › Automations (`perRuleDay`), over or
   * under it: past it, a run waits for my go-ahead. Refused with `schedule`.
   */
  perDay: Schema.optionalKey(PerDay),
  /**
   * Its runs that end well tell nothing, nor do the sessions they open, whether they started alone
   * or on my go-ahead: for a rule that starts often, whose page says what came of it. What waits
   * for me and what fails still tell. Not part of what I saw when I let it start alone
   * (`AloneSight`): it changes nothing of what the rule may do.
   */
  quiet: Schema.optionalKey(Schema.Boolean),
  /**
   * How it starts when it is created (`RuleStart`): read then only, never kept, never read again
   * when it is saved over itself. A plugin may give it too: its rule then starts as a dry run.
   */
  start: Schema.optionalKey(RuleStart),
})
export type RuleSpec = typeof RuleSpec.Type

/**
 * What I look at when I let a rule start alone, what `SightView` draws: the action and its digest,
 * the inputs the rule fixes and those it takes from its event, when (`on`, sorted, `gather`,
 * `perDay`) and where (`where`, `whereOn`, `workspace`). Its
 * fingerprint (`seenOf`) is my yes: when one of these changes, the rule asks me again. Neither its
 * name, nor `enabled`, nor `editor`, nor `quiet` are part of it, nor the caps of Settings › Automations, which
 * apply live.
 */
export const AloneSight = Schema.Struct({
  subject: Subject,
  /** `Launchable.digest`: the action as it was when I looked. */
  digest: Schema.String,
  inputs: Schema.Record(Schema.String, Value),
  /** `RuleSpec.inputsFrom`; absent when it takes none: what I saw of such a rule stays as it was. */
  inputsFrom: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** Sorted, each once. */
  on: Schema.Array(EventName),
  where: Schema.Record(Schema.String, RuleScalar),
  whereOn: Schema.Record(Schema.String, Schema.Record(Schema.String, RuleScalar)),
  workspace: Schema.NullOr(Schema.String),
  /** When a rule that starts at a time starts, never its pause; absent for a rule on events. */
  schedule: Schema.optionalKey(ScheduleSight),
  /** How it gathers its events; absent when it starts once per event. */
  gather: Schema.optionalKey(Gather),
  /** Its own cap of a day; absent when it has the one of Settings › Automations. */
  perDay: Schema.optionalKey(PerDay),
})
export type AloneSight = typeof AloneSight.Type

/**
 * My yes to a rule starting alone: what I saw, whole, and when. `saw: null`: given before Daive
 * kept what I saw (a rule of an older home); the engine adopts what it sees at its first start.
 */
export const Allowed = Schema.Struct({ at: Schema.Number, saw: Schema.NullOr(AloneSight) })
export type Allowed = typeof Allowed.Type

/**
 * A rule that starts as a dry run (`Rule.shadow`): since when, and up to when I looked at its dry
 * runs (`SeenDryRuns`): those launched after `seenAt` are still to look at.
 */
export const RuleShadow = Schema.Struct({ since: Schema.Number, seenAt: Schema.Number })
export type RuleShadow = typeof RuleShadow.Type

/** How many runs in a row a rule that starts at a time may fail alone before it asks first again. */
export const FAILURES_BEFORE_FALL_BACK = 3

/**
 * A rule that starts at a time and asks first again (`Rule.fellBack`): its runs started alone
 * failed `FAILURES_BEFORE_FALL_BACK` times in a row; when, and the last of them.
 */
export const RuleFellBack = Schema.Struct({ at: Schema.Number, run: Schema.String })
export type RuleFellBack = typeof RuleFellBack.Type

/**
 * Where a rule stands now (`standingOf`): `shadow`, it starts on its own as a dry run, its writes
 * held (it wins over the others while `Rule.shadow` is set); `ask`, it asks me first; `alone`, it
 * starts alone as I allowed; `changed`, I allowed it, but what I saw changed since, so it asks me
 * again; `unknown`, I allowed it, but its action is not known to Daive now.
 */
export const RuleStanding = Schema.Literals(["alone", "ask", "changed", "unknown", "shadow"])
export type RuleStanding = typeof RuleStanding.Type

/** A rule as the core keeps it. */
export const Rule = Schema.Struct({
  ...RuleSpec.fields,
  /** Who saved it: `core` for one written on the Automations page, else a plugin's id. */
  owner: Schema.String,
  /**
   * Events before this moment are not its: set when it is saved new, enabled again, or fires on
   * another event, so that nothing that already happened fires it.
   */
  since: Schema.Number,
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  /** My yes to its starting alone; `null`: it asks me first. Only the core writes it, on my gesture. */
  allowed: Schema.NullOr(Allowed),
  /**
   * It starts on its own as a dry run (`RuleShadow`), until I let it go live (`AskFirst`,
   * `AllowAlone`), which clears it. Written by the core alone; absent: `null`, it is live.
   */
  shadow: Schema.optionalKey(Schema.NullOr(RuleShadow)),
  /**
   * It started at a time alone and its runs failed `FAILURES_BEFORE_FALL_BACK` times in a row
   * (neither interrupted, nor cancelled, nor dry runs): the core took my yes back, as Asks first
   * does, and says so here until I let it start alone again (`AllowAlone`), which clears it.
   * Written by the core alone; absent: `null`.
   */
  fellBack: Schema.optionalKey(Schema.NullOr(RuleFellBack)),
})
export type Rule = typeof Rule.Type

/** A rule as the Automations page shows it: where it stands now, and what it would start alone. */
export const RuleView = Schema.Struct({
  ...Rule.fields,
  standing: RuleStanding,
  /** `null`: its action is not known to Daive now. */
  sight: Schema.NullOr(AloneSight),
  /**
   * How many of its events wait now to start one run, over all its targets, for a rule that gathers
   * them (`RuleSpec.gather`); absent: none.
   */
  held: Schema.optionalKey(Schema.Int),
})
export type RuleView = typeof RuleView.Type

/** The id of a rule across owners, as `LaunchedBy.Rule.rule` says it: `<owner>/<id>`. */
export const ruleKeyOf = (rule: { readonly owner: string; readonly id: string }): string =>
  `${rule.owner}/${rule.id}`

/**
 * Where a firing stands: `launching`, kept before its launch (a restart launches it again: its run
 * has an id of the rule and the event, so a second launch gives the run the first made);
 * `launched`, its run is in the queue (`mode` says whether it waits for my go-ahead, its `note`
 * why); `skipped`, a guardrail, a run already there or a plan that needs me stopped it (its `note`
 * says which).
 */
export const FiringStatus = Schema.Literals(["launching", "launched", "skipped"])
export type FiringStatus = typeof FiringStatus.Type

/** The event a firing came of: its id, name and moment. */
export const FiringEvent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  at: Schema.Number,
})
export type FiringEvent = typeof FiringEvent.Type

/**
 * The due time a firing of a rule that starts at a time came of (`core.clock.due`): when it was
 * due, how late it rang, how many earlier ones it stands for, and why it was late.
 */
export const FiringDue = Schema.Struct({
  at: Schema.Number,
  lateMinutes: Schema.Number,
  missed: Schema.Number,
  why: Schema.Literals(["onTime", "off", "asleep"]),
})
export type FiringDue = typeof FiringDue.Type

/** What came of one event for one rule. References and states only, as a run's notices. */
export const Firing = Schema.Struct({
  /** `<owner>/<rule>@<event>`: a rule fires once per event. */
  id: Schema.String,
  owner: Schema.String,
  rule: Schema.String,
  /** The rule's name when it fired: the history still says it once the rule is gone. */
  ruleName: Schema.String,
  event: FiringEvent,
  /** What the event happened to, when it happened to an entity: the target of the launch. */
  target: Schema.NullOr(EntityRef),
  /** The top run of the event's tree, when a run recorded it: the cap per run counts by it. */
  root: Schema.NullOr(Schema.String),
  /** How many rules led to it, this one included: 1 for an event no rule's run recorded. */
  depth: Schema.Number,
  subject: Subject,
  /**
   * `alone` when its run starts by itself, `ask` when its run waits for my go-ahead, `shadow` when
   * its run starts by itself as a dry run.
   */
  mode: RuleMode,
  status: FiringStatus,
  /** The run it launched, or the run already there that made it skip. */
  run: Schema.NullOr(Schema.String),
  /** Why it was skipped, or why its run waits for my go-ahead. */
  note: Schema.NullOr(Text),
  /** A firing of an older home that waited, launched on my go-ahead: not a start alone. */
  released: Schema.optionalKey(Schema.Boolean),
  /** How many earlier waiting firings of its rule it took the place of. */
  replaced: Schema.optionalKey(Schema.Int),
  /**
   * How many events it stands for, for a rule that gathers them (`RuleSpec.gather`): its `event` is
   * the last of them.
   */
  gathered: Schema.optionalKey(Schema.Int),
  /** The due time it came of, for a rule that starts at a time. */
  due: Schema.optionalKey(FiringDue),
  /** When it fired. */
  at: Schema.Number,
  /** When it reached its status: what its owner reads it from (`Rules.follow`). */
  settledAt: Schema.Number,
})
export type Firing = typeof Firing.Type

/** The id of the firing of `rule` for `event`. */
export const firingIdOf = (rule: { readonly owner: string; readonly id: string }, event: string) =>
  `${ruleKeyOf(rule)}@${event}`

/** The inputs a rule takes from an event whose data is `data`: only those it has. Pure. */
export const inputsFromEvent = (
  { inputsFrom }: Pick<RuleSpec, "inputsFrom">,
  data: DaiveEvent["data"],
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    Object.entries(inputsFrom ?? {}).flatMap(([input, field]) => {
      const value = Object.hasOwn(data, field) ? data[field] : null
      return value === undefined || value === null ? [] : [[input, value]]
    }),
  )

type EventOfRule = Pick<DaiveEvent, "name" | "at" | "data" | "scope">

const holds = (conditions: Readonly<Record<string, RuleScalar>>, event: EventOfRule): boolean =>
  Object.entries(conditions).every(([field, value]) => event.data[field] === value)

/** Whether an event is one no rule fires on, whatever it says: what Daive or a dry run made happen. */
const madeByDaive = (event: EventOfRule): boolean =>
  // What a dry run made happen fires nothing: a dry run that started a real one is no dry run.
  event.scope?.byDaive === true || event.scope?.shadow === true

/**
 * Whether a rule on events written as `spec` would fire on `event`, whether it is enabled or not
 * and whenever it was saved: one of its events, its `where` and the conditions it holds that
 * event's name to (`whereOn`) held. Never on what Daive itself made happen (`scope.byDaive`: its
 * own write read back from the service), so that no rule fires on what a run of Daive just did
 * outside; nor on what a dry run made happen (`scope.shadow`). A rule that starts at a time never
 * fires on an event (its due times are its own): what the engine reads and the editor's replay
 * ("Last 7 days") share.
 */
export const wouldMatch = (
  spec: Pick<RuleSpec, "on" | "where" | "whereOn" | "schedule">,
  event: EventOfRule,
): boolean =>
  !madeByDaive(event) &&
  spec.schedule === undefined &&
  event.name !== CLOCK_DUE_EVENT &&
  spec.on.includes(event.name) &&
  holds(spec.where, event) &&
  holds(spec.whereOn?.[event.name] ?? {}, event)

/**
 * Whether `rule` fires on `event`: enabled, from its `since`, and as `wouldMatch` says. A rule
 * that starts at a time fires only on its own due times (`core.clock.due` whose `data.rule` is its
 * key), never on what Daive or a dry run made happen either.
 */
export const ruleMatches = (rule: Rule, event: EventOfRule): boolean => {
  if (!rule.enabled || event.at < rule.since) return false
  if (event.name === CLOCK_DUE_EVENT) {
    return !madeByDaive(event) && rule.schedule !== undefined && event.data.rule === ruleKeyOf(rule)
  }
  return wouldMatch(rule, event)
}

/** What the Automations page shows: every rule, and the latest firings, the newest first. */
export const AutomationsView = Schema.Struct({
  rules: Schema.Array(RuleView),
  firings: Schema.Array(Firing),
})
export type AutomationsView = typeof AutomationsView.Type
