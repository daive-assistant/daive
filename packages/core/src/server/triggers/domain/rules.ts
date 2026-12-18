/**
 * The firing engine's pure part: its files, how a rule is saved over the one before, the
 * guardrails' counts, and what is kept of the firings.
 */
import {
  type Allowed,
  EventCursor,
  Firing,
  type FiringStatus,
  isDaivePage,
  isRunUnderWay,
  type LaunchedBy,
  type Need,
  Rule,
  type RuleSpec,
  type RunStatus,
  type Text,
  TriggersMessages,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { firingsFileV1toV2, rulesFileV1toV2 } from "./ruleMigrations.ts"

const DAY = 86_400_000

/** The rules saved, and where the engine stopped reading the events. */
export const RulesFile = Schema.Struct({
  version: Schema.Literal(2),
  rules: Schema.Array(Rule),
  /** The last event read; `null` before the first start, which reads only what comes after it. */
  readUpTo: Schema.NullOr(EventCursor),
})
export type RulesFile = typeof RulesFile.Type

export const RULES_FILE_NAME = "rules.json"
export const RULES_FILE_SPEC = {
  schema: RulesFile,
  version: 2,
  migrations: { 1: rulesFileV1toV2 },
  empty: { version: 2, rules: [], readUpTo: null } satisfies RulesFile,
} as const

/** The firings kept: the history of the Automations page, and the idempotence of a rule. */
export const FiringsFile = Schema.Struct({
  version: Schema.Literal(2),
  firings: Schema.Array(Firing),
})
export type FiringsFile = typeof FiringsFile.Type

export const FIRINGS_FILE_NAME = "firings.json"
export const FIRINGS_FILE_SPEC = {
  schema: FiringsFile,
  version: 2,
  migrations: { 1: firingsFileV1toV2 },
  empty: { version: 2, firings: [] } satisfies FiringsFile,
} as const

/**
 * How many firings are kept, at most, and for how long. What waits for me is kept as long as the
 * days kept: a firing is history once it settled.
 */
export const FIRINGS_KEPT = { count: 1000, days: 30 } as const

/**
 * `spec` as the core keeps it: its `editor` only when it is a page of Daive (`isDaivePage`), so that
 * the Automations page never links elsewhere; dropped otherwise.
 */
export const withEditorChecked = (spec: RuleSpec): RuleSpec => {
  if (spec.editor === undefined || isDaivePage(spec.editor)) return spec
  const { editor: _, ...rest } = spec
  return rest
}

/**
 * The fields of a `RuleSpec`, and nothing else: what a caller adds to it at run time (an `allowed`,
 * a `mode` of an older SDK) is never kept.
 */
const specFieldsOf = (spec: RuleSpec): RuleSpec => ({
  id: spec.id,
  name: spec.name,
  enabled: spec.enabled,
  on: spec.on,
  where: spec.where,
  ...(spec.whereOn === undefined ? {} : { whereOn: spec.whereOn }),
  subject: spec.subject,
  inputs: spec.inputs,
  ...(spec.workspace === undefined ? {} : { workspace: spec.workspace }),
  ...(spec.editor === undefined ? {} : { editor: spec.editor }),
})

/**
 * `spec` saved by `owner` over `previous` (`undefined`: a new one). It fires only from `now` on
 * when it is new, enabled again, or fires on an event it did not: what already happened fires
 * nothing. My yes to its starting alone is `previous`'s: whoever saves a rule neither keeps one it
 * did not have nor gives one (`allowedRule` alone does, on my gesture). Removed and saved again,
 * it asks first.
 */
export const savedRuleOf = (
  previous: Rule | undefined,
  given: RuleSpec,
  owner: string,
  now: number,
): Rule => {
  const spec = specFieldsOf(given)
  const on = [...new Set(spec.on)]
  const fresh =
    previous === undefined ||
    (!previous.enabled && spec.enabled) ||
    on.some((name) => !previous.on.includes(name))
  return {
    ...spec,
    on,
    owner,
    since: fresh ? now : previous.since,
    createdAt: previous?.createdAt ?? now,
    updatedAt: previous !== undefined && sameSpec(previous, spec, on) ? previous.updatedAt : now,
    allowed: previous?.allowed ?? null,
  }
}

/** The rule `id` of `owner` among `rules`, if it is there. */
export const ruleIn = (rules: ReadonlyArray<Rule>, owner: string, id: string): Rule | undefined =>
  rules.find((rule) => rule.owner === owner && rule.id === id)

/** `rules` with the rule `id` of `owner` given my yes `allowed` (`null`: it asks first). */
export const allowedRule = (
  rules: ReadonlyArray<Rule>,
  owner: string,
  id: string,
  allowed: Allowed | null,
): ReadonlyArray<Rule> =>
  rules.map((rule) => (rule.owner === owner && rule.id === id ? { ...rule, allowed } : rule))

const specOf = (spec: RuleSpec, on: ReadonlyArray<string>) =>
  JSON.stringify([
    spec.name,
    spec.enabled,
    on,
    spec.where,
    spec.whereOn ?? {},
    spec.subject,
    spec.inputs,
    spec.workspace ?? null,
    spec.editor ?? null,
  ])

const sameSpec = (previous: Rule, spec: RuleSpec, on: ReadonlyArray<string>) =>
  specOf(previous, previous.on) === specOf(spec, on)

/** The rules of `owner` replaced by `specs`, the other owners' kept, in the order they were saved. */
export const replacedRules = (
  rules: ReadonlyArray<Rule>,
  owner: string,
  specs: ReadonlyArray<RuleSpec>,
  now: number,
): ReadonlyArray<Rule> => {
  const theirs = rules.filter((rule) => rule.owner === owner)
  const others = rules.filter((rule) => rule.owner !== owner)
  const saved = specs.map((spec) =>
    savedRuleOf(
      theirs.find((rule) => rule.id === spec.id),
      spec,
      owner,
      now,
    ),
  )
  return [...others, ...saved]
}

/** The rule `spec` of `owner` saved among `rules`: replaced where it was, else added last. */
export const withRule = (
  rules: ReadonlyArray<Rule>,
  owner: string,
  spec: RuleSpec,
  now: number,
): { readonly rules: ReadonlyArray<Rule>; readonly rule: Rule } => {
  const previous = rules.find((rule) => rule.owner === owner && rule.id === spec.id)
  const rule = savedRuleOf(previous, spec, owner, now)
  return {
    rule,
    rules:
      previous === undefined
        ? [...rules, rule]
        : rules.map((one) => (one === previous ? rule : one)),
  }
}

/** The id given twice in `specs`, if one is. */
export const twiceIn = (specs: ReadonlyArray<RuleSpec>): string | undefined =>
  specs.find((spec, i) => specs.findIndex((other) => other.id === spec.id) !== i)?.id

const ofRule = (firing: Firing, rule: { readonly owner: string; readonly id: string }) =>
  firing.owner === rule.owner && firing.rule === rule.id

/** Whether `firing` is a launch alone: what the caps of a day and of a run count. */
const isLaunchAlone = (firing: Firing): boolean =>
  firing.status === "launched" && firing.released !== true

/** How many times `rule` started alone on the day `day`. */
export const launchedOn = (
  firings: ReadonlyArray<Firing>,
  rule: Rule,
  day: string,
  dayOf: (at: number) => string,
): number =>
  firings.filter(
    (firing) => ofRule(firing, rule) && isLaunchAlone(firing) && dayOf(firing.at) === day,
  ).length

/** How many times `rule` started alone on an event of the run tree `root`. */
export const launchedFor = (firings: ReadonlyArray<Firing>, rule: Rule, root: string): number =>
  firings.filter((firing) => ofRule(firing, rule) && isLaunchAlone(firing) && firing.root === root)
    .length

/** How many of `runs` the trigger `trigger` (`<plugin>/<trigger>`) launched on the day `day`. */
export const triggeredOn = (
  runs: Iterable<{ readonly launchedBy: LaunchedBy; readonly createdAt: number }>,
  trigger: string,
  day: string,
  dayOf: (at: number) => string,
): number => {
  let count = 0
  for (const { launchedBy: by, createdAt } of runs) {
    if (by._tag === "Trigger" && by.trigger === trigger && dayOf(createdAt) === day) count += 1
  }
  return count
}

/**
 * How many of `runs` launched alone are under way: what the cap of the runs launched alone at once
 * counts. `alone` says whether a run was launched alone (the runs' own `startedAlone`).
 */
export const launchedAlone = <R extends { readonly status: RunStatus }>(
  runs: Iterable<R>,
  alone: (run: R) => boolean,
): number => {
  let count = 0
  for (const run of runs) if (isRunUnderWay(run.status) && alone(run)) count += 1
  return count
}

/** The firing moved to `status`, with what goes with it, at `now`. */
export const settledFiring = (
  firing: Firing,
  status: Exclude<FiringStatus, "launching">,
  now: number,
  more: { readonly run?: string | null; readonly note?: Text | null } = {},
): Firing => ({ ...firing, status, settledAt: now, ...more })

/**
 * What a restart finds: a firing kept before its launch whose launch was cut. When its run was
 * made (`runs`: the run launched for its rule and event, found by the caller), it launched:
 * settled so, never launched twice. Else it waits for me rather than launch twice, whoever owns
 * its rule: the Automations page drains the core's queue as a plugin's.
 */
export const recoveredFirings = (
  firings: ReadonlyArray<Firing>,
  runs: ReadonlyMap<string, string | null>,
  now: number,
): ReadonlyArray<Firing> =>
  firings.map((firing) => {
    if (firing.status !== "launching") return firing
    const run = runs.get(firing.id) ?? null
    if (run !== null) return settledFiring(firing, "launched", now, { run, note: null })
    const { released: _, ...cut } = firing
    return settledFiring(cut, "queued", now, {
      note: TriggersMessages.text("note.interrupted"),
    })
  })

/**
 * The firings `ids` of `owner` (`null`: of any owner, as I see them all) that still wait for my
 * go-ahead, dismissed: skipped, with why (I dismissed them, or deleted what they were for). The
 * others are left as they are.
 */
export const dismissedFirings = (
  firings: ReadonlyArray<Firing>,
  owner: string | null,
  ids: ReadonlyArray<string>,
  now: number,
): ReadonlyArray<Firing> =>
  firings.map((firing) =>
    (owner === null || firing.owner === owner) &&
    firing.status === "queued" &&
    ids.includes(firing.id)
      ? settledFiring(firing, "skipped", now, { note: TriggersMessages.text("note.dismissed") })
      : firing,
  )

/**
 * The ids of the firings that wait for my go-ahead whose rule is not among `rules` any more: a
 * firing whose rule is gone can never be launched, and is dismissed with it.
 */
export const orphanedFirings = (
  firings: ReadonlyArray<Firing>,
  owner: string,
  rules: ReadonlyArray<Rule>,
): ReadonlyArray<string> =>
  firings
    .filter(
      (firing) =>
        firing.owner === owner &&
        firing.status === "queued" &&
        !rules.some((rule) => ofRule(firing, rule)),
    )
    .map((firing) => firing.id)

/**
 * What is kept, the newest first: every firing whose launch is under way; of the last
 * `FIRINGS_KEPT.days` days, every firing that waits for my go-ahead and every launch alone of the
 * last two days (what the caps of the day and of a run count: however many other firings come,
 * they are never dropped), and of the others the newest `FIRINGS_KEPT.count`. Two days, as a day
 * of the clock may last 25 hours.
 */
export const prunedFirings = (
  firings: ReadonlyArray<Firing>,
  now: number,
): ReadonlyArray<Firing> => {
  let others = 0
  return firings.filter((firing) => {
    if (firing.status === "launching") return true
    if (now - firing.at > FIRINGS_KEPT.days * DAY) return false
    if (firing.status === "queued") return true
    if (isLaunchAlone(firing) && now - firing.at <= 2 * DAY) return true
    others += 1
    return others <= FIRINGS_KEPT.count
  })
}

/**
 * `next` (the firings as a change leaves them, `before` as they were) with each firing that moved
 * given its own moment of settling, after the last one's: in the order they settle, so that its
 * owner, reading from the last `settledAt` it read (`settledAfter`), misses none settled in the
 * same millisecond. A launch under way is not settled yet.
 */
export const stampedFirings = (
  before: ReadonlyArray<Firing>,
  next: ReadonlyArray<Firing>,
  now: number,
): ReadonlyArray<Firing> => {
  const previous = new Map(before.map((firing) => [firing.id, firing]))
  let last = before.reduce((latest, firing) => Math.max(latest, firing.settledAt), 0)
  return next.map((firing) => {
    if (firing.status === "launching" || previous.get(firing.id) === firing) return firing
    last = Math.max(now, last + 1)
    return { ...firing, settledAt: last }
  })
}

/** The firings of `owner` that reached their status after `after`, the oldest first. */
export const settledAfter = (
  firings: ReadonlyArray<Firing>,
  owner: string,
  after: number | null,
): ReadonlyArray<Firing> =>
  firings
    .filter(
      (firing) =>
        firing.owner === owner &&
        firing.status !== "launching" &&
        (after === null || firing.settledAt > after),
    )
    .toSorted((a, b) => a.settledAt - b.settledAt || a.id.localeCompare(b.id))

/** Why a launch alone did not start, from what its plan needs; the launch's own sentence else. */
export const heldBackOf = (failure: {
  readonly needs: ReadonlyArray<Need>
  readonly message: Text
}): Text => {
  for (const need of failure.needs) {
    switch (need._tag) {
      case "Workspace":
        return TriggersMessages.text("note.workspace")
      case "NoWorkspace":
      case "Checkout":
        return need.reason
      case "TargetGone":
        return TriggersMessages.text("note.targetGone")
      case "Busy":
        return TriggersMessages.text("note.busy")
      case "Input":
      case "Reading":
        return TriggersMessages.text("note.input", { name: need.name })
      case "Issues":
        return TriggersMessages.text("note.issues")
      default:
        break
    }
  }
  return failure.message
}
