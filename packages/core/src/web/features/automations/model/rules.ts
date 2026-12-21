// What the Automations page reads of the rules and their firings: mine and the plugins', the last
// firing of each, the history, how many of their runs wait for my go-ahead in the queue, and the
// conditions in words. Every function here is pure: the words come in.

import {
  CORE_RULES_OWNER,
  type Firing,
  type FiringStatus,
  type GateRun,
  isTextKey,
  type Rule,
  type RuleScalar,
  type RuleStanding,
  ruleKeyOf,
  type TargetLookup,
  type TargetRef,
  targetKey,
} from "@daive/sdk/contracts"

/** The key of a firing's status in the feature's catalog. */
export const firingStatusKey = (status: FiringStatus) => `firing.${status}` as const

/** The key of where a rule stands (alone, asks me first, asks me again…) in the feature's catalog. */
export const standingKey = (standing: RuleStanding) => `mode.${standing}` as const

/** Whether `rule` is one of mine, written on the Automations page (owner `core`). */
export const isMine = (rule: { readonly owner: string }): boolean => rule.owner === CORE_RULES_OWNER

/** A rule's name as shown: its id when it has none. */
export const ruleNameOf = (rule: Rule): string => (rule.name.trim() === "" ? rule.id : rule.name)

/** The rules in the order the page lists them: by name, then by id. */
export const rulesInOrder = <R extends Rule>(rules: ReadonlyArray<R>): ReadonlyArray<R> =>
  rules.toSorted((a, b) => ruleNameOf(a).localeCompare(ruleNameOf(b)) || a.id.localeCompare(b.id))

/** My rules, then the plugins' rules, each in order. */
export const rulesByOwner = <R extends Rule>(
  rules: ReadonlyArray<R>,
): { readonly mine: ReadonlyArray<R>; readonly plugins: ReadonlyArray<R> } => ({
  mine: rulesInOrder(rules.filter(isMine)),
  plugins: rulesInOrder(rules.filter((rule) => !isMine(rule))),
})

/** The key of the rule a firing came of (`ruleKeyOf`). */
export const ruleKeyOfFiring = (firing: Firing): string =>
  ruleKeyOf({ owner: firing.owner, id: firing.rule })

/**
 * The latest firing of each rule kept, by `<owner>/<id>`: the one that fired last, the one settled
 * last when two fired at once.
 */
export const lastFiringsOf = (firings: ReadonlyArray<Firing>): ReadonlyMap<string, Firing> => {
  const last = new Map<string, Firing>()
  for (const firing of firings) {
    const key = ruleKeyOfFiring(firing)
    const held = last.get(key)
    if (
      held === undefined ||
      firing.at > held.at ||
      (firing.at === held.at && firing.settledAt > held.settledAt)
    )
      last.set(key, firing)
  }
  return last
}

/** What came of the firings, the latest settled first. */
export const historyOf = (firings: ReadonlyArray<Firing>): ReadonlyArray<Firing> =>
  firings.toSorted((a, b) => b.settledAt - a.settledAt || b.at - a.at)

/**
 * How many runs of the queue started alone wait for my go-ahead: a rule that asks first, one held
 * by its cap of the day, a plugin's launch past its own. They wait in the queue, not here.
 */
export const approvalCountOf = (runs: ReadonlyArray<GateRun>): number =>
  runs.filter(
    (run) =>
      run.parent === null && run.alone && run.status === "queued" && run.hold?.approval === true,
  ).length

/** The notes of a launch skipped because its plan needs me: a workspace, an input, a target… */
const NEEDS_ME = new Set(
  ["workspace", "input", "targetGone", "issues"].map((need) => `core.triggers.note.${need}`),
)

/**
 * Whether `firing` was skipped because its plan needs me: its row then offers to open the launch,
 * its action and target filled in.
 */
export const needsLaunch = (firing: Firing): boolean =>
  firing.status === "skipped" &&
  firing.run === null &&
  firing.note !== null &&
  isTextKey(firing.note) &&
  NEEDS_ME.has(firing.note.key)

/** The firings of one rule (`<owner>/<id>`), or all of them for `null`. */
export const firingsOfRule = (
  firings: ReadonlyArray<Firing>,
  rule: string | null,
): ReadonlyArray<Firing> =>
  rule === null ? firings : firings.filter((firing) => ruleKeyOfFiring(firing) === rule)

/**
 * The rules the firings came of, each once, in the order they first come: its key and the name it
 * had then (a deleted rule keeps it).
 */
export const firingRulesOf = (
  firings: ReadonlyArray<Firing>,
): ReadonlyArray<{ readonly key: string; readonly name: string }> => {
  const seen = new Map<string, string>()
  for (const firing of firings) {
    const key = ruleKeyOfFiring(firing)
    if (!seen.has(key)) seen.set(key, firing.ruleName)
  }
  return [...seen].map(([key, name]) => ({ key, name }))
}

/**
 * Whether `key` (`<owner>/<id>`) names no rule: it is neither one of `rules` nor the rule of any
 * firing kept (a deleted rule's firings stay, and are still its history).
 */
export const isUnknownRule = (
  key: string,
  rules: ReadonlyArray<Rule>,
  firings: ReadonlyArray<Firing>,
): boolean =>
  !rules.some((one) => ruleKeyOf(one) === key) &&
  !firings.some((one) => ruleKeyOfFiring(one) === key)

/** The targets of these firings, each once, in the order they first come. */
export const firingTargetsOf = (firings: ReadonlyArray<Firing>): ReadonlyArray<TargetRef> => {
  const seen = new Map<string, TargetRef>()
  for (const firing of firings) {
    if (firing.target === null) continue
    const key = targetKey(firing.target)
    if (!seen.has(key)) seen.set(key, { kind: firing.target.kind, id: firing.target.id })
  }
  return [...seen.values()]
}

/**
 * The label of each target found (`team/api!42`), by `targetKey`. A target that is gone, or has
 * no label, is not there: its row says its kind and id.
 */
export const targetLabelsOf = (
  lookups: ReadonlyArray<TargetLookup>,
): ReadonlyMap<string, string> => {
  const labels = new Map<string, string>()
  for (const lookup of lookups) {
    if (lookup._tag === "Found" && lookup.snapshot.label.trim() !== "")
      labels.set(targetKey(lookup.snapshot.ref), lookup.snapshot.label)
  }
  return labels
}

// ——— Conditions in words ———

/** A field of an event's data held to a value. */
export interface Condition {
  readonly field: string
  readonly value: RuleScalar
}

/** Conditions that hold for one event (`event`, its name), or for every event (`null`). */
export interface ConditionGroup {
  readonly event: string | null
  readonly conditions: ReadonlyArray<Condition>
}

const conditionsOf = (where: Readonly<Record<string, RuleScalar>>): ReadonlyArray<Condition> =>
  Object.entries(where).map(([field, value]) => ({ field, value }))

/**
 * The conditions of `rule`: `where` first (every event), then those of each of its events in the
 * order of `on`. One on an event it does not fire on never applies, and is left out; so is an
 * empty group.
 */
export const ruleConditionsOf = (rule: Rule): ReadonlyArray<ConditionGroup> =>
  [
    { event: null, conditions: conditionsOf(rule.where) },
    ...rule.on.map((event) => ({ event, conditions: conditionsOf(rule.whereOn?.[event] ?? {}) })),
  ].filter((group) => group.conditions.length > 0)

/** How the page says conditions: what `conditionLinesOf` composes. */
export interface ConditionWording {
  /** A value: a text quoted, a number, yes or no. */
  readonly value: (value: RuleScalar) => string
  /** One condition: "targetBranch is “main”". */
  readonly condition: (field: string, value: string) => string
  /** Several, joined: "a, b and c". */
  readonly all: (parts: ReadonlyArray<string>) => string
  /** The conditions on every event. */
  readonly always: (conditions: string) => string
  /** The conditions on one event, by its words. */
  readonly on: (event: string, conditions: string) => string
  /** An event's words: its kind's label, or its name when Daive does not know it. */
  readonly event: (name: string) => string
}

/** The conditions in words, one line per group, in their order. */
export const conditionLinesOf = (
  groups: ReadonlyArray<ConditionGroup>,
  words: ConditionWording,
): ReadonlyArray<string> =>
  groups.map((group) => {
    const conditions = words.all(
      group.conditions.map((one) => words.condition(one.field, words.value(one.value))),
    )
    return group.event === null
      ? words.always(conditions)
      : words.on(words.event(group.event), conditions)
  })

/**
 * Whether the rules of a plugin open in their editor now: only while that plugin is active
 * (`active`, the ids of the active plugins), its pages not found otherwise; `null` while the
 * plugins are read.
 */
export const pluginEditorOf = (
  rule: Rule,
  active: ReadonlySet<string> | null,
): string | undefined => (active?.has(rule.owner) === true ? rule.editor : undefined)

/**
 * Whether a plugin's rule waits for its plugin (`active`, the ids of the active plugins): its
 * plugin is not here, so it does not start. Never one of mine; not known while the plugins are read.
 */
export const ownerGoneOf = (
  rule: { readonly owner: string },
  active: ReadonlySet<string> | null,
): boolean => !isMine(rule) && active !== null && !active.has(rule.owner)
