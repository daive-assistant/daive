/**
 * The replay of a rule as I write it ("Last 7 days"): what it would have done on the events kept,
 * without launching anything.
 */
import {
  BACKTEST_MOMENTS,
  BACKTEST_TARGETS,
  type Backtest,
  type BacktestMoment,
  type DaiveEvent,
  type LabelledRef,
  type RuleSpec,
  targetKey,
  wouldMatch,
} from "@daive/sdk/contracts"
import { burstsOf } from "./gather.ts"

/** What the replay holds a rule to: the guardrails of Settings › Automations it can count. */
export interface BacktestGuard {
  /** How many times a rule starts on its own in a day. */
  readonly perRuleDay: number
  /** How many rules may lead to a launch. */
  readonly depth: number
}

/** The target of an event, as the replay names it: its entity, labelled by its source if it has one. */
const targetOf = (event: DaiveEvent): LabelledRef | null =>
  event.entity === undefined
    ? null
    : {
        kind: event.entity.kind,
        id: event.entity.id,
        label: event.source.label ?? event.entity.id,
      }

/**
 * What `spec` would have done on `events` (any order), from `from` on: each event it fires on
 * (`wouldMatch`: never what Daive or a dry run made happen), at a depth the guard allows, starts it
 * until its day's cap (its own, `perDay`, else `guard.perRuleDay`, the day by `dayOf`, as the engine counts it) is
 * reached; past it, the event is held back (`capped`). A rule that gathers starts once per burst, on
 * its last event. What would depend on runs that never
 * happened (the same action under way on the target, the queue) is not replayed. `cut`: fewer
 * days are kept than asked, `from` is where they start.
 */
export const backtestOf = (
  spec: Pick<RuleSpec, "on" | "where" | "whereOn" | "schedule" | "gather" | "perDay">,
  events: ReadonlyArray<DaiveEvent>,
  options: {
    readonly from: number
    readonly cut: boolean
    readonly guard: BacktestGuard
    readonly dayOf: (at: number) => string
    /** The workspace of the run an event happened in, while that run is kept. */
    readonly workspaceOf: (event: DaiveEvent) => string | undefined
  },
): Backtest => {
  const { from, cut, guard, dayOf, workspaceOf } = options
  const matched = events
    .filter(
      (event) =>
        event.at >= from && wouldMatch(spec, event) && (event.scope?.depth ?? 0) + 1 <= guard.depth,
    )
    .toSorted((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  const cap = spec.perDay ?? guard.perRuleDay
  const perDay = new Map<string, number>()
  const targets = new Map<string, { target: LabelledRef; count: number; last: number }>()
  const moments: Array<BacktestMoment> = []
  let started = 0
  let capped = 0
  let firstCap: number | null = null
  const starts = spec.gather === undefined ? matched : burstsOf(spec.gather, matched, workspaceOf)
  for (const event of starts) {
    const day = dayOf(event.at)
    const today = perDay.get(day) ?? 0
    const held = today >= cap
    const target = targetOf(event)
    if (held) {
      capped += 1
      firstCap ??= event.at
    } else {
      perDay.set(day, today + 1)
      started += 1
      if (target !== null) {
        const key = targetKey(target)
        const known = targets.get(key)
        targets.set(key, {
          target: known?.target ?? target,
          count: (known?.count ?? 0) + 1,
          last: event.at,
        })
      }
    }
    moments.push({ event: event.id, name: event.name, at: event.at, target, capped: held })
  }
  return {
    from,
    cut,
    started,
    capped,
    firstCap,
    targets: [...targets.values()]
      .toSorted((a, b) => b.count - a.count || b.last - a.last)
      .slice(0, BACKTEST_TARGETS)
      .map(({ target, count }) => ({ target, count })),
    moments: moments.toReversed().slice(0, BACKTEST_MOMENTS),
  }
}
