/**
 * What I see when I let a rule start alone, and whether it is still what I saw: pure, shared by the
 * core's engine, its `AllowAlone` and the web, so that the fingerprint I send is the one it checks.
 */
import { Schema } from "effect"
import type { Launchable } from "../actions/Action.ts"
import { canonicalJson, fingerprint } from "../values/fingerprint.ts"
import { Value } from "../values/Value.ts"
import {
  type Allowed,
  type AloneSight,
  Gather,
  type RuleShadow,
  type RuleSpec,
  type RuleStanding,
} from "./Rule.ts"

/**
 * What would start alone of `rule`, its action being `action` now: `null` when the action is not
 * known to Daive now (its plugin not loaded yet, or gone).
 */
export const aloneSightOf = (
  rule: Pick<
    RuleSpec,
    | "subject"
    | "inputs"
    | "inputsFrom"
    | "on"
    | "where"
    | "whereOn"
    | "workspace"
    | "schedule"
    | "gather"
    | "perDay"
  >,
  action: Pick<Launchable, "digest"> | null,
): AloneSight | null =>
  action === null
    ? null
    : {
        subject: { kind: rule.subject.kind, name: rule.subject.name },
        digest: action.digest,
        inputs: rule.inputs,
        ...(Object.keys(rule.inputsFrom ?? {}).length === 0
          ? {}
          : { inputsFrom: rule.inputsFrom ?? {} }),
        on: [...new Set(rule.on)].toSorted(),
        where: rule.where,
        whereOn: rule.whereOn ?? {},
        workspace: rule.workspace ?? null,
        // Only for a rule that starts at a time: what I saw of a rule on events stays as it was.
        ...(rule.schedule === undefined
          ? {}
          : { schedule: { when: rule.schedule.when, late: rule.schedule.late } }),
        // Only when the rule has one, so that a yes given to a rule without keeps its fingerprint.
        ...(rule.gather === undefined
          ? {}
          : { gather: { quietMs: rule.gather.quietMs, atMostMs: rule.gather.atMostMs } }),
        ...(rule.perDay === undefined ? {} : { perDay: rule.perDay }),
      }

/** The fingerprint of `sight`: what `AllowAlone` takes as `seen`. The order of keys counts for nothing. */
export const seenOf = (sight: AloneSight): string => fingerprint(sight as unknown as Value)

/**
 * Where a rule stands, given my yes (`allowed`), what it would start alone now (`sight`) and
 * whether it starts as a dry run (`shadow`), in this order: a dry run, `shadow`; no yes, it asks;
 * its action unknown, `unknown`; a yes given before Daive kept what I saw, alone; else alone when
 * what I saw is what it is now, `changed` otherwise.
 */
export const standingOf = (
  allowed: Allowed | null,
  sight: AloneSight | null,
  shadow: RuleShadow | null = null,
): RuleStanding => {
  if (shadow !== null) return "shadow"
  if (allowed === null) return "ask"
  if (sight === null) return "unknown"
  if (allowed.saw === null) return "alone"
  return seenOf(allowed.saw) === seenOf(sight) ? "alone" : "changed"
}

/** One thing that changed between what I saw and what a rule would start alone now. */
export const SightChange = Schema.TaggedUnion({
  /** The action itself: another one, or its definition edited (its digest). */
  Action: {},
  /** An input the rule fixes: `null` on the side where it is not fixed. */
  Input: { name: Schema.String, before: Schema.NullOr(Value), after: Schema.NullOr(Value) },
  /** An input it takes from its event: the field's name, `null` on the side where it takes none. */
  InputFrom: {
    name: Schema.String,
    before: Schema.NullOr(Schema.String),
    after: Schema.NullOr(Schema.String),
  },
  /** How it gathers its events: `null` on the side where it starts once per event. */
  Gather: { before: Schema.NullOr(Gather), after: Schema.NullOr(Gather) },
  /** Its own cap of a day: `null` on the side where it has the common one. */
  PerDay: { before: Schema.NullOr(Schema.Number), after: Schema.NullOr(Schema.Number) },
  /** When it fires (`on`, `schedule`), or where (`where`, `whereOn`, `workspace`). */
  Other: { part: Schema.Literals(["when", "where"]) },
})
export type SightChange = typeof SightChange.Type

const same = (a: unknown, b: unknown) =>
  canonicalJson((a ?? null) as Value) === canonicalJson((b ?? null) as Value)

/** What changed from `saw` to `now`: the action, then each input by name, then when, how it gathers, its cap, and where. */
export const sightChanges = (saw: AloneSight, now: AloneSight): ReadonlyArray<SightChange> => {
  const changes: Array<SightChange> = []
  if (!same(saw.subject, now.subject) || saw.digest !== now.digest) {
    changes.push({ _tag: "Action" })
  }
  const names = [...new Set([...Object.keys(saw.inputs), ...Object.keys(now.inputs)])].toSorted()
  for (const name of names) {
    const before = saw.inputs[name] ?? null
    const after = now.inputs[name] ?? null
    if (!same(before, after)) changes.push({ _tag: "Input", name, before, after })
  }
  const taken = { before: saw.inputsFrom ?? {}, after: now.inputsFrom ?? {} }
  for (const name of [
    ...new Set([...Object.keys(taken.before), ...Object.keys(taken.after)]),
  ].toSorted()) {
    const before = taken.before[name] ?? null
    const after = taken.after[name] ?? null
    if (before !== after) changes.push({ _tag: "InputFrom", name, before, after })
  }
  if (!same(saw.on, now.on) || !same(saw.schedule, now.schedule)) {
    changes.push({ _tag: "Other", part: "when" })
  }
  if (!same(saw.gather, now.gather)) {
    changes.push({ _tag: "Gather", before: saw.gather ?? null, after: now.gather ?? null })
  }
  if (!same(saw.perDay, now.perDay)) {
    changes.push({ _tag: "PerDay", before: saw.perDay ?? null, after: now.perDay ?? null })
  }
  if (
    !same(saw.where, now.where) ||
    !same(saw.whereOn, now.whereOn) ||
    saw.workspace !== now.workspace
  ) {
    changes.push({ _tag: "Other", part: "where" })
  }
  return changes
}
