/**
 * The dry runs of a rule that starts as one (`Rule.shadow`): what the section "Dry runs" of its
 * page and the Go live dialog read (`ListDryRuns`).
 */
import { Schema } from "effect"
import { RunSummary } from "../runs/Run.ts"

/** One dry run of a rule, with how many writes it and its steps held. */
export const DryRun = Schema.Struct({ run: RunSummary, held: Schema.Int })
export type DryRun = typeof DryRun.Type

/**
 * The dry runs a rule launched alone, kept now: the newest `DRY_RUNS_SHOWN` (`runs`), and over all
 * of them how many there are, the writes they held, how many failed, what they cost, and how many
 * I have not looked at yet (`unseen`: launched after my last look, or still under way).
 */
export const DryRuns = Schema.Struct({
  runs: Schema.Array(DryRun),
  total: Schema.Int,
  held: Schema.Int,
  failed: Schema.Int,
  costUsd: Schema.Number,
  unseen: Schema.Int,
})
export type DryRuns = typeof DryRuns.Type

/** How many dry runs a rule starts before I look at them: past them, what it fires is skipped. */
export const DRY_RUNS_BEFORE_REVIEW = 5

/** How many dry runs `ListDryRuns` gives, the newest. */
export const DRY_RUNS_SHOWN = 20
