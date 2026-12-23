/**
 * What a rule that gathers its events (`RuleSpec.gather`) holds of them, pure: one entry per rule
 * and target (per workspace for events about no entity), when it is due, and what a change of the
 * rules drops.
 */
import {
  canonicalJson,
  type DaiveEvent,
  EntityRef,
  FiringEvent,
  type Gather,
  type Rule,
  type RuleSpec,
  ruleKeyOf,
  targetKey,
  type Value,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The events of one rule on one target that wait for its firing, references only. */
export const HeldEvents = Schema.Struct({
  owner: Schema.String,
  rule: Schema.String,
  /** What they happened to; `null` for events about no entity. */
  target: Schema.NullOr(EntityRef),
  /**
   * For events about no entity: the workspace of the run they happened in, where what they start
   * runs. Absent when they happened in none: the rule's own.
   */
  workspace: Schema.optionalKey(Schema.String),
  first: FiringEvent,
  /** The last one: the firing is its own (`firingIdOf`). */
  last: FiringEvent,
  count: Schema.Int,
  /** One of them was written outside: so is what the run they start reads. */
  outside: Schema.Boolean,
})
export type HeldEvents = typeof HeldEvents.Type

type Named = Pick<HeldEvents, "owner" | "rule" | "target" | "workspace">

/** What the events of a rule are gathered by: their target, else the workspace they happened in. */
const placeKeyOf = (target: EntityRef | null, workspace: string | undefined): string =>
  target === null ? `@${workspace ?? ""}` : targetKey(target)

const keyOf = ({ owner, rule, target, workspace }: Named): string =>
  `${ruleKeyOf({ owner, id: rule })} ${placeKeyOf(target, workspace)}`

/** What `held` has of the rule and place of `named`, if anything. */
export const heldIn = (held: ReadonlyArray<HeldEvents>, named: Named): HeldEvents | undefined => {
  const key = keyOf(named)
  return held.find((one) => keyOf(one) === key)
}

/**
 * `held` with `event` of `rule` counted: with those already held on its target, else on its own.
 * `workspace` is the one of the run it happened in, if any: what gathers events about no entity.
 * One already counted (read again) changes nothing: each event has its own moment, in order.
 */
export const withHeld = (
  held: ReadonlyArray<HeldEvents>,
  rule: Pick<Rule, "owner" | "id">,
  event: Pick<DaiveEvent, "id" | "name" | "at" | "trust" | "entity">,
  workspace: string | null = null,
): ReadonlyArray<HeldEvents> => {
  const last: FiringEvent = { id: event.id, name: event.name, at: event.at }
  const outside = event.trust === "outside"
  const named = {
    owner: rule.owner,
    rule: rule.id,
    target: event.entity ?? null,
    ...(event.entity !== undefined || workspace === null ? {} : { workspace }),
  }
  const before = heldIn(held, named)
  if (before === undefined) return [...held, { ...named, first: last, last, count: 1, outside }]
  if (event.at <= before.last.at) return held
  return held.map((one) =>
    one === before ? { ...one, last, count: one.count + 1, outside: one.outside || outside } : one,
  )
}

/** `held` without `gone`, unless an event came to it since. */
export const withoutHeld = (
  held: ReadonlyArray<HeldEvents>,
  gone: HeldEvents,
): ReadonlyArray<HeldEvents> => {
  const now = heldIn(held, gone)
  return now?.last.id === gone.last.id ? held.filter((one) => one !== now) : held
}

/**
 * When what is held is due: `quietMs` after the last event, `atMostMs` after the first at most. At
 * once when its rule no longer gathers.
 */
export const dueAtOf = (
  gather: Gather | undefined,
  held: { readonly first: { readonly at: number }; readonly last: { readonly at: number } },
): number =>
  gather === undefined
    ? held.last.at
    : Math.min(held.last.at + gather.quietMs, held.first.at + gather.atMostMs)

/** What decides which events are a rule's: a change of it drops what was held for the rule before. */
const watchedBy = (rule: Pick<RuleSpec, "on" | "where" | "whereOn">): string =>
  canonicalJson([
    [...new Set(rule.on)].toSorted(),
    rule.where,
    rule.whereOn ?? {},
  ] as unknown as Value)

/**
 * What is left of `held` once the rules `before` are saved as `after`: nothing of a rule turned off,
 * removed, that starts at a time now, or saved with other events or conditions.
 */
export const heldAfter = (
  held: ReadonlyArray<HeldEvents>,
  before: ReadonlyArray<Rule>,
  after: ReadonlyArray<Rule>,
): ReadonlyArray<HeldEvents> =>
  held.filter((one) => {
    const of = (rules: ReadonlyArray<Rule>) =>
      rules.find((rule) => rule.owner === one.owner && rule.id === one.rule)
    const was = of(before)
    const is = of(after)
    if (is === undefined || !is.enabled || is.schedule !== undefined) return false
    return was === undefined || watchedBy(was) === watchedBy(is)
  })

/**
 * What a rule that gathers starts on in a replay: the last event of each burst, when it was due.
 * `workspaceOf` gives the workspace of the run an event happened in, as when it is held.
 */
export const burstsOf = (
  gather: Gather,
  events: ReadonlyArray<DaiveEvent>,
  workspaceOf: (event: DaiveEvent) => string | undefined,
): ReadonlyArray<DaiveEvent> => {
  const open = new Map<string, { readonly first: DaiveEvent; readonly last: DaiveEvent }>()
  const ended: Array<{ readonly at: number; readonly last: DaiveEvent }> = []
  for (const event of events) {
    const key = placeKeyOf(event.entity ?? null, workspaceOf(event))
    const burst = open.get(key)
    const at = burst === undefined ? null : dueAtOf(gather, burst)
    if (burst !== undefined && at !== null && event.at < at) {
      open.set(key, { first: burst.first, last: event })
      continue
    }
    if (burst !== undefined && at !== null) ended.push({ at, last: burst.last })
    open.set(key, { first: event, last: event })
  }
  for (const burst of open.values()) ended.push({ at: dueAtOf(gather, burst), last: burst.last })
  return ended.toSorted((a, b) => a.at - b.at).map((burst) => burst.last)
}
