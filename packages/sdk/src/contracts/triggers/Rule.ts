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
 * How a rule acts on an event: `queue`, the firing waits for my go-ahead (what a new rule does);
 * `auto`, it launches alone, a choice made per rule. A run a rule launched alone has the rule
 * behind it (`Grant.behind: "rule"`), and still asks me before any write toward the outside.
 */
export const RuleMode = Schema.Literals(["auto", "queue"])
export type RuleMode = typeof RuleMode.Type

/** The mode of a rule that says none yet: it asks first. */
export const DEFAULT_RULE_MODE: RuleMode = "queue"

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
  mode: RuleMode,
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
})
export type Rule = typeof Rule.Type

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
  rules: Schema.Array(Rule),
  firings: Schema.Array(Firing),
})
export type AutomationsView = typeof AutomationsView.Type
