/**
 * What a rule I am writing would have done on the events Daive kept (`ListBacktest`): the section
 * "Last 7 days" of its editor. Nothing is launched to say it.
 */
import { Schema } from "effect"
import { LabelledRef } from "../values/Value.ts"

/** One event the rule would have fired on. */
export const BacktestMoment = Schema.Struct({
  /** The event's id: what "Dry run on this" launches on (`DryRunOn`). */
  event: Schema.String,
  name: Schema.String,
  at: Schema.Number,
  target: Schema.NullOr(LabelledRef),
  /** Its day's cap was reached: it would not have started. */
  capped: Schema.Boolean,
})
export type BacktestMoment = typeof BacktestMoment.Type

/**
 * The replay of a rule from `from` on: how many times it would have started, how many its cap of
 * a day held back and when it first did, the targets it would have started on most (the first
 * `BACKTEST_TARGETS`), and its moments, the newest `BACKTEST_MOMENTS` first. `cut`: this machine
 * keeps fewer days of events than asked, `from` is where they start. The replay holds the rule to
 * its cap of a day and the depth of a chain, not to what would depend on runs that never happened.
 */
export const Backtest = Schema.Struct({
  from: Schema.Number,
  cut: Schema.Boolean,
  started: Schema.Int,
  capped: Schema.Int,
  firstCap: Schema.NullOr(Schema.Number),
  targets: Schema.Array(Schema.Struct({ target: LabelledRef, count: Schema.Int })),
  moments: Schema.Array(BacktestMoment),
})
export type Backtest = typeof Backtest.Type

/** How many days back the editor replays a rule. */
export const BACKTEST_DAYS = 7

/** How many moments the replay gives, the newest. */
export const BACKTEST_MOMENTS = 20

/** How many targets the replay names, those it would have started on most. */
export const BACKTEST_TARGETS = 3
