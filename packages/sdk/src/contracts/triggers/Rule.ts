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
import { type DaiveEvent, EventName } from "../events/Event.ts"
import { CORE_SOURCE } from "../notifications/Notification.ts"
import { EntityRef } from "../store/Entity.ts"
import { Text } from "../values/Text.ts"
import { Value } from "../values/Value.ts"

/** The owner of the rules the person writes on the Automations page; a plugin's are its id. */
export const CORE_RULES_OWNER = CORE_SOURCE

/** A rule's id in its owner: words and dashes, such as `fix-ci` or `r-1a2b3c4d`. */
export const RULE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

/**
 * How a firing acted on its event: `ask`, it waited for my go-ahead (what a new rule does);
 * `alone`, it went toward its launch by itself, as I allowed (`Rule.allowed`). A run a rule
 * launched alone has the rule behind it (`Grant.behind: "rule"`), and still asks me before any
 * write toward the outside.
 */
export const RuleMode = Schema.Literals(["alone", "ask"])
export type RuleMode = typeof RuleMode.Type

/** How a rule starts until I let it start alone: it asks first. */
export const DEFAULT_RULE_MODE: RuleMode = "ask"

/** A scalar an event's field is compared with: equal, or the rule does not fire. */
export const RuleScalar = Schema.Union([Schema.String, Schema.Number, Schema.Boolean])
export type RuleScalar = typeof RuleScalar.Type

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
   * Where it runs when its event happens to no entity and in no run: a workspace's id. Without
   * it, such a firing waits for me, its plan needing a place.
   */
  workspace: Schema.optionalKey(Schema.String),
  /**
   * The page of Daive where I edit it (`isDaivePage`), for a rule a plugin saved: the Automations
   * page links there, and does not edit it itself. Absent: shown without a link.
   */
  editor: Schema.optionalKey(Schema.String),
})
export type RuleSpec = typeof RuleSpec.Type

/**
 * What I look at when I let a rule start alone, what `SightView` draws: the action and its digest,
 * the inputs the rule fixes, when (`on`, sorted) and where (`where`, `whereOn`, `workspace`). Its
 * fingerprint (`seenOf`) is my yes: when one of these changes, the rule asks me again. Neither its
 * name, nor `enabled`, nor `editor` are part of it, nor the caps of Settings › Automations, which
 * apply live.
 */
export const AloneSight = Schema.Struct({
  subject: Subject,
  /** `Launchable.digest`: the action as it was when I looked. */
  digest: Schema.String,
  inputs: Schema.Record(Schema.String, Value),
  /** Sorted, each once. */
  on: Schema.Array(EventName),
  where: Schema.Record(Schema.String, RuleScalar),
  whereOn: Schema.Record(Schema.String, Schema.Record(Schema.String, RuleScalar)),
  workspace: Schema.NullOr(Schema.String),
})
export type AloneSight = typeof AloneSight.Type

/**
 * My yes to a rule starting alone: what I saw, whole, and when. `saw: null`: given before Daive
 * kept what I saw (a rule of an older home); the engine adopts what it sees at its first start.
 */
export const Allowed = Schema.Struct({ at: Schema.Number, saw: Schema.NullOr(AloneSight) })
export type Allowed = typeof Allowed.Type

/**
 * Where a rule stands now (`standingOf`): `ask`, it asks me first; `alone`, it starts alone as I
 * allowed; `changed`, I allowed it, but what I saw changed since, so it asks me again; `unknown`,
 * I allowed it, but its action is not known to Daive now.
 */
export const RuleStanding = Schema.Literals(["alone", "ask", "changed", "unknown"])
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
})
export type Rule = typeof Rule.Type

/** A rule as the Automations page shows it: where it stands now, and what it would start alone. */
export const RuleView = Schema.Struct({
  ...Rule.fields,
  standing: RuleStanding,
  /** `null`: its action is not known to Daive now. */
  sight: Schema.NullOr(AloneSight),
})
export type RuleView = typeof RuleView.Type

/** The id of a rule across owners, as `LaunchedBy.Rule.rule` says it: `<owner>/<id>`. */
export const ruleKeyOf = (rule: { readonly owner: string; readonly id: string }): string =>
  `${rule.owner}/${rule.id}`

/**
 * Where a firing stands: `launching`, kept before its launch (a restart finds it and lets it wait
 * for me rather than launch twice); `launched`, its run started; `queued`, it waits for my go-ahead
 * (a rule that asks first, or one that could not start alone: its `note` says why); `skipped`, a
 * guardrail or a run already there stopped it (its `note` says which).
 */
export const FiringStatus = Schema.Literals(["launching", "launched", "queued", "skipped"])
export type FiringStatus = typeof FiringStatus.Type

/** The event a firing came of: its id, name and moment. */
export const FiringEvent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  at: Schema.Number,
})
export type FiringEvent = typeof FiringEvent.Type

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
  /** `alone` when it went toward its launch by itself, `ask` when it waited for me from the start. */
  mode: RuleMode,
  status: FiringStatus,
  /** The run it launched, or the run already there that made it skip. */
  run: Schema.NullOr(Schema.String),
  note: Schema.NullOr(Text),
  /** It waited, and I gave the go-ahead (`RunQueuedFiring`): launched by me, not by the rule alone. */
  released: Schema.optionalKey(Schema.Boolean),
  /** When it fired. */
  at: Schema.Number,
  /** When it reached its status: what its owner reads it from (`Rules.follow`). */
  settledAt: Schema.Number,
})
export type Firing = typeof Firing.Type

/** The id of the firing of `rule` for `event`. */
export const firingIdOf = (rule: { readonly owner: string; readonly id: string }, event: string) =>
  `${ruleKeyOf(rule)}@${event}`

/** Whether `firing` waits for my go-ahead: what the Automations page counts and offers to run. */
export const isFiringWaiting = (firing: { readonly status: FiringStatus }): boolean =>
  firing.status === "queued"

type EventOfRule = Pick<DaiveEvent, "name" | "at" | "data" | "scope">

const holds = (conditions: Readonly<Record<string, RuleScalar>>, event: EventOfRule): boolean =>
  Object.entries(conditions).every(([field, value]) => event.data[field] === value)

/**
 * Whether `rule` fires on `event`: enabled, one of its events, from its `since`, its `where` and
 * the conditions it holds that event's name to (`whereOn`) held. Never on what Daive itself made
 * happen (`scope.byDaive`: its own write read back from the service), so that no rule fires on
 * what a run of Daive just did outside.
 */
export const ruleMatches = (rule: Rule, event: EventOfRule): boolean =>
  rule.enabled &&
  event.scope?.byDaive !== true &&
  rule.on.includes(event.name) &&
  event.at >= rule.since &&
  holds(rule.where, event) &&
  holds(rule.whereOn?.[event.name] ?? {}, event)

/** What the Automations page shows: every rule, and the latest firings, the newest first. */
export const AutomationsView = Schema.Struct({
  rules: Schema.Array(RuleView),
  firings: Schema.Array(Firing),
})
export type AutomationsView = typeof AutomationsView.Type
