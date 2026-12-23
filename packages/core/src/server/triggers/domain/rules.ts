/**
 * The firing engine's pure part: its files, how a rule is saved over the one before, the
 * guardrails' counts, and what is kept of the firings.
 */
import {
  type Allowed,
  aloneSightOf,
  type DaiveEvent,
  DRY_RUNS_BEFORE_REVIEW,
  EventCursor,
  FAILURES_BEFORE_FALL_BACK,
  Firing,
  type FiringDue,
  type FiringStatus,
  type Hold,
  isDaivePage,
  isRunUnderWay,
  type Launchable,
  type LaunchedBy,
  type Need,
  type OnSchedule,
  Rule,
  type RuleFellBack,
  type RuleMode,
  type RuleShadow,
  type RuleSpec,
  type RunStatus,
  standingOf,
  type Text,
  TriggersMessages,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { HeldEvents, heldAfter } from "./gather.ts"
import { firingsFileV1toV2, firingsFileV2toV3, rulesFileV1toV2 } from "./ruleMigrations.ts"

const DAY = 86_400_000

/**
 * The rules saved, where the engine stopped reading the events, and the events held for the rules
 * that gather them: kept in one file, written in one go, so that an event the reading went past is
 * held, and one held is never read again.
 */
export const RulesFile = Schema.Struct({
  version: Schema.Literal(2),
  rules: Schema.Array(Rule),
  /** The last event read; `null` before the first start, which reads only what comes after it. */
  readUpTo: Schema.NullOr(EventCursor),
  /** Absent while nothing is held, as a file of before rules gathered. */
  gathering: Schema.optionalKey(Schema.Array(HeldEvents)),
})
export type RulesFile = typeof RulesFile.Type

export const RULES_FILE_NAME = "rules.json"
export const RULES_FILE_SPEC = {
  schema: RulesFile,
  version: 2,
  migrations: { 1: rulesFileV1toV2 },
  empty: { version: 2, rules: [], readUpTo: null } satisfies RulesFile,
} as const

/** The events `file` holds for the rules that gather them. */
export const gatheringOf = (file: RulesFile): ReadonlyArray<HeldEvents> => file.gathering ?? []

/** `file` holding `gathering`: the key is left out when nothing is held. */
export const withGathering = (file: RulesFile, gathering: ReadonlyArray<HeldEvents>): RulesFile => {
  const { gathering: _, ...rest } = file
  return gathering.length === 0 ? rest : { ...rest, gathering }
}

/** `file` with its rules saved as `rules`, what a change of them drops no longer held. */
export const withRules = (file: RulesFile, rules: ReadonlyArray<Rule>): RulesFile =>
  withGathering({ ...file, rules }, heldAfter(gatheringOf(file), file.rules, rules))

/**
 * The firings kept: the history of the Automations page, and the idempotence of a rule.
 * `setAside`: the firings of an older home that waited for my go-ahead (`firingsFileV2toV3`), each
 * still to launch as a run that waits for it, once the plugins are there.
 */
export const FiringsFile = Schema.Struct({
  version: Schema.Literal(3),
  firings: Schema.Array(Firing),
  setAside: Schema.Array(Firing),
})
export type FiringsFile = typeof FiringsFile.Type

export const FIRINGS_FILE_NAME = "firings.json"
export const FIRINGS_FILE_SPEC = {
  schema: FiringsFile,
  version: 3,
  migrations: { 1: firingsFileV1toV2, 2: firingsFileV2toV3 },
  empty: { version: 3, firings: [], setAside: [] } satisfies FiringsFile,
} as const

/** How many firings are kept, at most, and for how long: a firing is history once it settled. */
export const FIRINGS_KEPT = { count: 1000, days: 30 } as const

/** How many runs of one rule may wait in the queue: past them, what it fires is skipped. */
export const RULE_RUNS_WAITING = 50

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
 * a `mode` of an older SDK) is never kept. A rule that starts at a time fires on no event: its
 * `on`, `where`, `whereOn` and `inputsFrom` are dropped.
 */
const specFieldsOf = (spec: RuleSpec): RuleSpec => {
  const scheduled = spec.schedule !== undefined
  return {
    id: spec.id,
    name: spec.name,
    enabled: spec.enabled,
    on: scheduled ? [] : spec.on,
    where: scheduled ? {} : spec.where,
    ...(spec.whereOn === undefined || scheduled ? {} : { whereOn: spec.whereOn }),
    subject: spec.subject,
    inputs: spec.inputs,
    ...(scheduled || Object.keys(spec.inputsFrom ?? {}).length === 0
      ? {}
      : { inputsFrom: spec.inputsFrom ?? {} }),
    ...(spec.workspace === undefined ? {} : { workspace: spec.workspace }),
    ...(spec.editor === undefined ? {} : { editor: spec.editor }),
    ...(spec.schedule === undefined ? {} : { schedule: scheduleFieldsOf(spec.schedule) }),
    ...(spec.gather === undefined
      ? {}
      : { gather: { quietMs: spec.gather.quietMs, atMostMs: spec.gather.atMostMs } }),
    ...(spec.perDay === undefined ? {} : { perDay: spec.perDay }),
    ...(spec.quiet === true ? { quiet: true } : {}),
  }
}

/** A rule's moment, its pause kept only when there is one: a rule saved without stays as it was. */
const scheduleFieldsOf = (schedule: OnSchedule): OnSchedule =>
  typeof schedule.notBefore === "number"
    ? { when: schedule.when, late: schedule.late, notBefore: schedule.notBefore }
    : { when: schedule.when, late: schedule.late }

/** Whether `rule` starts at a time another than `previous`'s (or `previous` started on events). */
const anotherTime = (previous: Rule, spec: RuleSpec): boolean =>
  spec.schedule !== undefined &&
  (previous.schedule === undefined ||
    JSON.stringify(previous.schedule.when) !== JSON.stringify(spec.schedule.when))

/**
 * `rule` starting as a dry run (`shadow`), or live (`null`): the key is left out when it is live,
 * as a rule kept before dry runs reads.
 */
export const withShadow = (rule: Rule, shadow: RuleShadow | null): Rule => {
  const { shadow: _, ...rest } = rule
  return shadow === null ? rest : { ...rest, shadow }
}

/**
 * `spec` saved by `owner` over `previous` (`undefined`: a new one). It fires only from `now` on
 * when it is new, enabled again, fires on an event it did not, or starts at another time (or at a
 * time, where it fired on events): what already happened, or was already due, fires nothing. My
 * yes to its starting alone is `previous`'s: whoever saves a rule neither keeps one it did not
 * have nor gives one (`allowedRule` alone does, on my gesture). So is whether it starts as a dry
 * run: `spec.start` is read only when it is new (`shadow`: a dry run from `now`), never kept.
 * Removed and saved again, it starts as `spec.start` says.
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
    on.some((name) => !previous.on.includes(name)) ||
    anotherTime(previous, spec)
  const shadow =
    previous === undefined
      ? given.start === "shadow"
        ? { since: now, seenAt: now }
        : null
      : (previous.shadow ?? null)
  return withFellBack(
    withShadow(
      {
        ...spec,
        on,
        owner,
        since: fresh ? now : previous.since,
        createdAt: previous?.createdAt ?? now,
        updatedAt:
          previous !== undefined && sameSpec(previous, spec, on) ? previous.updatedAt : now,
        allowed: previous?.allowed ?? null,
      },
      shadow,
    ),
    previous?.fellBack ?? null,
  )
}

/**
 * `rule` that asks first again after its runs alone failed (`fellBack`), or not (`null`): the key
 * is left out when it did not, as a rule kept before reads.
 */
export const withFellBack = (rule: Rule, fellBack: RuleFellBack | null): Rule => {
  const { fellBack: _, ...rest } = rule
  return fellBack === null ? rest : { ...rest, fellBack }
}

/** The name of a rule as its notes say it: the person's own, else its id. */
export const nameOf = (rule: Rule): string => (rule.name.trim() === "" ? rule.id : rule.name)

/**
 * Why what `rule` launched alone may no longer start alone now, its action being `action` now
 * (`null`: unknown to Daive), checked again as its run leaves the queue: gone, turned off, back to
 * asking first, or changed since my yes (S1). `null` when my yes still holds.
 */
export const whyNotAlone = (
  rule: Rule | undefined,
  action: Pick<Launchable, "digest"> | null,
): Text | null => {
  if (rule === undefined) return TriggersMessages.text("release.ruleGone")
  if (!rule.enabled) return TriggersMessages.text("note.off")
  const standing = standingOf(rule.allowed, aloneSightOf(rule, action))
  if (standing === "alone") return null
  return standing === "ask"
    ? TriggersMessages.text("note.asks", { rule: nameOf(rule) })
    : TriggersMessages.text("note.changed")
}

/** The rule `id` of `owner` among `rules`, if it is there. */
export const ruleIn = (rules: ReadonlyArray<Rule>, owner: string, id: string): Rule | undefined =>
  rules.find((rule) => rule.owner === owner && rule.id === id)

/**
 * `rules` with the rule `id` of `owner` given my yes `allowed` (`null`: it asks first): either way
 * it is live, no longer a dry run (Go live has these two ways out). My yes clears what said it
 * asks first again after its failures (`fellBack`); asking first keeps it.
 */
export const allowedRule = (
  rules: ReadonlyArray<Rule>,
  owner: string,
  id: string,
  allowed: Allowed | null,
): ReadonlyArray<Rule> =>
  rules.map((rule) => {
    if (rule.owner !== owner || rule.id !== id) return rule
    const live = withShadow({ ...rule, allowed }, null)
    return allowed === null ? live : withFellBack(live, null)
  })

/** `rules` with the rule `id` of `owner` changed by `f`. */
export const changedRule = (
  rules: ReadonlyArray<Rule>,
  owner: string,
  id: string,
  f: (rule: Rule) => Rule,
): ReadonlyArray<Rule> =>
  rules.map((rule) => (rule.owner === owner && rule.id === id ? f(rule) : rule))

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
    spec.schedule ?? null,
    spec.inputsFrom ?? {},
    spec.gather ?? null,
    spec.perDay ?? null,
    spec.quiet === true,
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

/** How a rule starts on its own: live (`alone`), or as a dry run (`shadow`). */
export type OnItsOwn = Exclude<RuleMode, "ask">

/**
 * Whether `firing` is a launch on its own of `mode`: what the caps of a day and of a run count,
 * the dry runs apart from the live ones (going live in the afternoon finds the cap of the day as
 * the live runs left it). One whose run waits for my go-ahead (`ask`), or that I released in an
 * older home, is not.
 */
const isLaunchOnItsOwn = (firing: Firing, mode: OnItsOwn = "alone"): boolean =>
  firing.status === "launched" && firing.mode === mode && firing.released !== true

/** How many times `rule` started on its own as `mode` (`alone` by default) on the day `day`. */
export const launchedOn = (
  firings: ReadonlyArray<Firing>,
  rule: Rule,
  day: string,
  dayOf: (at: number) => string,
  mode: OnItsOwn = "alone",
): number =>
  firings.filter(
    (firing) => ofRule(firing, rule) && isLaunchOnItsOwn(firing, mode) && dayOf(firing.at) === day,
  ).length

/** How many times `rule` started on its own as `mode` (`alone` by default) for the run tree `root`. */
export const launchedFor = (
  firings: ReadonlyArray<Firing>,
  rule: Rule,
  root: string,
  mode: OnItsOwn = "alone",
): number =>
  firings.filter(
    (firing) => ofRule(firing, rule) && isLaunchOnItsOwn(firing, mode) && firing.root === root,
  ).length

/** A run as the guardrails read it. */
interface RunOfRule {
  readonly launchedBy: LaunchedBy
  readonly createdAt: number
  readonly status: RunStatus
  readonly startedAt: number | null
  readonly hold: Hold | null
  readonly grant: { readonly behind: string; readonly shadow?: boolean }
  readonly parent?: string | null
}

/**
 * Whether `run` starts (or started) alone: nobody I am behind it, and it started, or waits in the
 * queue for its turn, not for my go-ahead. One I approved, or removed before it started, is not.
 */
const goesAlone = (run: RunOfRule): boolean =>
  run.grant.behind !== "me" &&
  (run.startedAt !== null || (run.status === "queued" && run.hold?.approval !== true))

/**
 * How many of `runs` the trigger `trigger` (`<plugin>/<trigger>`) launched alone on the day `day`:
 * what its cap of the day counts. One that waits for my go-ahead does not count.
 */
export const triggeredOn = (
  runs: Iterable<RunOfRule>,
  trigger: string,
  day: string,
  dayOf: (at: number) => string,
): number => {
  let count = 0
  for (const run of runs) {
    const by = run.launchedBy
    if (by._tag !== "Trigger" || by.trigger !== trigger) continue
    if (dayOf(run.createdAt) === day && goesAlone(run)) count += 1
  }
  return count
}

/** How many of `runs` the rule `rule` (`<owner>/<id>`) launched wait in the queue now. */
export const waitingOfRule = (runs: Iterable<RunOfRule>, rule: string): number => {
  let count = 0
  for (const run of runs) {
    const by = run.launchedBy
    if (by._tag === "Rule" && by.rule === rule && run.status === "queued") count += 1
  }
  return count
}

/**
 * The dry runs the rule `rule` (`<owner>/<id>`) launched on its own among `runs`, the newest
 * first: roots, of a firing I did not release (`LaunchedBy.Rule.released`), dry runs
 * (`grant.shadow`). The dry runs I launch myself on an event (`DryRunOn`) are released: they are
 * not its own.
 */
export const dryRunsOfRule = <R extends RunOfRule>(
  runs: Iterable<R>,
  rule: string,
): ReadonlyArray<R> => {
  const found: Array<R> = []
  for (const run of runs) {
    const by = run.launchedBy
    if (by._tag !== "Rule" || by.rule !== rule || by.released === true) continue
    if (run.grant.shadow !== true || (run.parent ?? null) !== null) continue
    found.push(run)
  }
  return found.toSorted((a, b) => b.createdAt - a.createdAt)
}

/**
 * How many of the dry runs of a rule (`dryRunsOfRule`) I have not looked at yet: launched after my
 * last look (`seenAt`), or still under way.
 */
export const unseenDryRuns = (dryRuns: Iterable<RunOfRule>, seenAt: number): number => {
  let count = 0
  for (const run of dryRuns) {
    if (run.createdAt > seenAt || isRunUnderWay(run.status)) count += 1
  }
  return count
}

/** Whether the rule whose unseen dry runs are `unseen` stops until I look at them. */
export const dryRunsDue = (unseen: number): boolean => unseen >= DRY_RUNS_BEFORE_REVIEW

/**
 * Whether `run` is a run the rule `rule` (`<owner>/<id>`) started alone, live: a root, of a firing
 * I did not release, nobody I am behind it, not a dry run.
 */
const startedAloneBy = (run: RunOfRule, rule: string): boolean => {
  const by = run.launchedBy
  return (
    by._tag === "Rule" &&
    by.rule === rule &&
    by.released !== true &&
    run.grant.behind !== "me" &&
    run.grant.shadow !== true &&
    (run.parent ?? null) === null
  )
}

/**
 * The last run of `rule` when its runs started alone since my yes failed
 * `FAILURES_BEFORE_FALL_BACK` times in a row, the newest last: it then asks first again (S1,
 * `Rule.fellBack`). Only a rule that starts at a time and that I let start alone: on events, its
 * failures may be about as many targets. A run interrupted or cancelled is neither a failure nor a
 * success, and is passed over; one under way ends nothing yet. `null` otherwise.
 */
export const fellBackRunOf = (
  rule: Rule,
  runs: Iterable<{ readonly id: string } & RunOfRule>,
): string | null => {
  if (rule.schedule === undefined || rule.allowed === null || (rule.shadow ?? null) !== null) {
    return null
  }
  const key = `${rule.owner}/${rule.id}`
  const since = rule.allowed.at
  const ended: Array<{ readonly id: string } & RunOfRule> = []
  for (const run of runs) {
    if (run.createdAt < since || !startedAloneBy(run, key)) continue
    if (run.status === "succeeded" || run.status === "failed") ended.push(run)
  }
  const last = ended.toSorted((a, b) => a.createdAt - b.createdAt).slice(-FAILURES_BEFORE_FALL_BACK)
  if (last.length < FAILURES_BEFORE_FALL_BACK) return null
  return last.every((run) => run.status === "failed") ? (last.at(-1)?.id ?? null) : null
}

/**
 * The ids of `runs` that rules of `owner` launched and that wait in the queue, whose rule is not
 * among `rules` any more (`<owner>/<id>`): nothing launches them now, they are cancelled.
 */
export const orphanedRuns = (
  runs: Iterable<{ readonly id: string } & RunOfRule>,
  owner: string,
  rules: ReadonlyArray<{ readonly owner: string; readonly id: string }>,
): ReadonlyArray<string> => {
  const kept = new Set(rules.map((rule) => `${rule.owner}/${rule.id}`))
  const found: Array<string> = []
  for (const run of runs) {
    const by = run.launchedBy
    if (by._tag !== "Rule" || run.status !== "queued") continue
    if (by.rule.startsWith(`${owner}/`) && !kept.has(by.rule)) found.push(run.id)
  }
  return found
}

/**
 * What a due time of the rule `rule` (`<owner>/<id>`) finds of its runs before it, so that two of
 * them never go at once: those that wait for my go-ahead and never started (`waitingForMe`: the new
 * due time takes their place), and one under way otherwise, in the queue for its turn included
 * (`underWay`: the due time is skipped).
 */
export const ruleRunsBefore = (
  runs: Iterable<{ readonly id: string } & RunOfRule>,
  rule: string,
): { readonly waitingForMe: ReadonlyArray<string>; readonly underWay: string | null } => {
  const waitingForMe: Array<string> = []
  let underWay: string | null = null
  for (const run of runs) {
    const by = run.launchedBy
    if (by._tag !== "Rule" || by.rule !== rule || !isRunUnderWay(run.status)) continue
    if (run.status === "queued" && run.startedAt === null && run.hold?.approval === true) {
      waitingForMe.push(run.id)
    } else underWay ??= run.id
  }
  return { waitingForMe, underWay }
}

/**
 * How many earlier firings a firing that takes the place of the runs `replaced` stands for: each
 * of them, and those each one had taken the place of.
 */
export const replacedCountOf = (
  firings: ReadonlyArray<Firing>,
  replaced: ReadonlyArray<string>,
): number =>
  replaced.reduce(
    (count, run) => count + 1 + (firings.find((one) => one.run === run)?.replaced ?? 0),
    0,
  )

/** What `WatchFirings` asks for: the firings of one rule, or of every rule of an owner. */
export interface FiringsQuery {
  readonly owner: string
  readonly rule?: string
  readonly after: number
  readonly limit: number
}

/**
 * The firings of `held` (the newest first) of the rule `query.rule` of `query.owner`, or of every
 * rule of that owner, that fired after `query.after`: the newest first, at most `query.limit`.
 */
export const firingsOf = (
  held: ReadonlyArray<Firing>,
  query: FiringsQuery,
): ReadonlyArray<Firing> =>
  held
    .filter(
      (one) =>
        one.owner === query.owner &&
        (query.rule === undefined || one.rule === query.rule) &&
        one.at > query.after,
    )
    .slice(0, Math.max(0, query.limit))

/** Two lists of firings that say the same: the same firings, each settled at the same moment. */
export const sameFirings = (a: ReadonlyArray<Firing>, b: ReadonlyArray<Firing>): boolean =>
  a.length === b.length &&
  a.every((one, i) => one.id === b[i]?.id && one.settledAt === b[i]?.settledAt)

/** A due time as `core.clock.due` says it, and whether it is still run; `null` when it is not one. */
export const dueOf = (
  event: Pick<DaiveEvent, "data">,
): (FiringDue & { readonly run: boolean }) | null => {
  const { dueAt, lateMinutes, missed, why, run } = event.data
  if (typeof dueAt !== "number" || typeof lateMinutes !== "number") return null
  if (typeof missed !== "number" || typeof run !== "boolean") return null
  if (why !== "onTime" && why !== "off" && why !== "asleep") return null
  return { at: dueAt, lateMinutes, missed, why, run }
}

/** Whether `run` is one the rules of `owner` launched, still in the queue: what it may withdraw. */
export const isQueuedOfOwner = (run: RunOfRule, owner: string): boolean =>
  run.launchedBy._tag === "Rule" &&
  run.launchedBy.rule.startsWith(`${owner}/`) &&
  run.status === "queued"

/** The firing moved to `status`, with what goes with it, at `now`. */
export const settledFiring = (
  firing: Firing,
  status: Exclude<FiringStatus, "launching">,
  now: number,
  more: { readonly run?: string | null; readonly note?: Text | null } = {},
): Firing => ({ ...firing, status, settledAt: now, ...more })

/**
 * What is kept, the newest first: every firing whose launch is under way; of the last
 * `FIRINGS_KEPT.days` days, every launch on its own (alone or as a dry run) of the last two days (what the caps of the day and
 * of a run count: however many other firings come, they are never dropped), and of the others the
 * newest `FIRINGS_KEPT.count`. Two days, as a day of the clock may last 25 hours.
 */
export const prunedFirings = (
  firings: ReadonlyArray<Firing>,
  now: number,
): ReadonlyArray<Firing> => {
  let others = 0
  return firings.filter((firing) => {
    if (firing.status === "launching") return true
    if (now - firing.at > FIRINGS_KEPT.days * DAY) return false
    const counted = isLaunchOnItsOwn(firing, "alone") || isLaunchOnItsOwn(firing, "shadow")
    if (counted && now - firing.at <= 2 * DAY) return true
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

/** Why a rule's launch was skipped, from what its plan needs; the launch's own sentence else. */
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
      case "NotOffered":
        if (need.only === undefined) break
        return TriggersMessages.text("note.elsewhere", { workspaces: need.only.join(", ") })
      default:
        break
    }
  }
  return failure.message
}
