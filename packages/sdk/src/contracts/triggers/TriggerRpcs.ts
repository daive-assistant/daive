import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { LaunchRefused } from "../launch/Launch.ts"
import { Refused } from "../values/Refused.ts"
import { Backtest } from "./Backtest.ts"
import { DryRuns } from "./DryRuns.ts"
import { AutomationsView, Firing, Rule, RuleSpec } from "./Rule.ts"

/** How many firings `WatchFirings` gives at most. */
export const WATCH_FIRINGS_LIMIT = 500

/**
 * The firing engine, as the Automations page reads it: every rule and what came of its events, and
 * the rules I write there myself (owner `core`). A rule a plugin saved is shown with a link to its
 * editor and cannot be changed here, but whether it starts alone is mine to say, on any rule
 * (`AllowAlone`, `AskFirst`): no plugin says it. What a rule launches waits in the queue, my
 * go-ahead included (`ApproveRuns`, `StopRun`). The guardrails are preferences
 * (`Preferences.automations`).
 */
export class TriggerRpcs extends RpcGroup.make(
  /** Every rule and the latest firings: then on each change. */
  Rpc.make("WatchAutomations", { success: AutomationsView, stream: true }),
  /**
   * The firings kept of one rule (`rule`) or of every rule of `owner`, that fired after `after`,
   * the newest first, at most `limit` (`WATCH_FIRINGS_LIMIT` at most), each with the due time it
   * came of (`Firing.due`): at once, then on each change of them.
   */
  Rpc.make("WatchFirings", {
    payload: {
      owner: Schema.String,
      rule: Schema.optionalKey(Schema.String),
      after: Schema.Number,
      limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: WATCH_FIRINGS_LIMIT })),
    },
    success: Schema.Array(Firing),
    stream: true,
  }),
  /**
   * Saves a rule of mine (owner `core`): new, or over the one of the same id, and how it starts,
   * in one go. `alone: { seen }`, it starts alone, `seen` being the fingerprint of what I saw
   * (`seenOf(aloneSightOf(rule, action))`); `null`, it asks me first; absent, my yes stays as it was
   * (a switch that only turns it on or off). Refused with why, nothing saved (an id that is not
   * one, an event that is not a name, what I saw no longer what it is).
   */
  Rpc.make("SaveRule", {
    payload: {
      rule: RuleSpec,
      alone: Schema.optionalKey(Schema.NullOr(Schema.Struct({ seen: Schema.String }))),
    },
    success: Rule,
    error: Refused,
  }),
  /**
   * The rule `rule` of `owner`, whoever owns it, starts alone (a dry run, it goes live so): `seen` is the fingerprint of what I
   * saw (`seenOf`), checked against what it is now. Refused with why (gone, its action unknown,
   * what I saw no longer what it is).
   */
  Rpc.make("AllowAlone", {
    payload: { owner: Schema.String, rule: Schema.String, seen: Schema.String },
    error: Refused,
  }),
  /**
   * The rule `rule` of `owner`, whoever owns it, asks me first again; a dry run, it goes live so.
   * Refused when it is gone.
   */
  Rpc.make("AskFirst", {
    payload: { owner: Schema.String, rule: Schema.String },
    error: Refused,
  }),
  /**
   * Removes the rule `id` of mine (owner `core`); nothing when there is none. The runs it left in
   * the queue are cancelled, saying it was deleted.
   */
  Rpc.make("DeleteRule", { payload: { id: Schema.String }, error: Refused }),
  /**
   * The dry runs the rule `rule` of `owner` launched on its own, kept now: the newest, and what
   * they add up to. Refused when the rule is gone.
   */
  Rpc.make("ListDryRuns", {
    payload: { owner: Schema.String, rule: Schema.String },
    success: DryRuns,
    error: Refused,
  }),
  /**
   * I looked at the dry runs of the rule `rule` of `owner` launched up to `upTo` (a run's
   * `createdAt`): they no longer hold it back, and its notice is read. Refused when it is gone.
   */
  Rpc.make("SeenDryRuns", {
    payload: { owner: Schema.String, rule: Schema.String, upTo: Schema.Number },
    error: Refused,
  }),
  /**
   * The rule `rule` of `owner`, whoever owns it, starts as a dry run again ("Dry run again", the
   * Undo of Go live): its runs that wait for my go-ahead become dry runs too. Refused when it is
   * gone.
   */
  Rpc.make("DryRunRule", {
    payload: { owner: Schema.String, rule: Schema.String },
    error: Refused,
  }),
  /**
   * What the rule `spec`, as I write it, would have done on the events kept of the last
   * `BACKTEST_DAYS` days ("Last 7 days"): nothing is launched, nothing is saved.
   */
  Rpc.make("ListBacktest", { payload: { spec: RuleSpec }, success: Backtest, error: Refused }),
  /**
   * A dry run of the rule `rule` of `owner` on the event `event`, kept still ("Dry run on this"):
   * launched as mine (`LaunchedBy.Rule.released`), never as one of its own; no firing is kept.
   * Refused with why (the rule or the event gone, its kind that cannot run dry, a plan that needs
   * me).
   */
  Rpc.make("DryRunOn", {
    payload: { owner: Schema.String, rule: Schema.String, event: Schema.String },
    success: Schema.Struct({ run: Schema.String }),
    error: LaunchRefused,
  }),
) {}
