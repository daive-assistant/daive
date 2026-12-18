import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { AutomationsView, Rule, RuleSpec } from "./Rule.ts"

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
   * The rule `rule` of `owner`, whoever owns it, starts alone: `seen` is the fingerprint of what I
   * saw (`seenOf`), checked against what it is now. Refused with why (gone, its action unknown,
   * what I saw no longer what it is).
   */
  Rpc.make("AllowAlone", {
    payload: { owner: Schema.String, rule: Schema.String, seen: Schema.String },
    error: Refused,
  }),
  /** The rule `rule` of `owner`, whoever owns it, asks me first again. Refused when it is gone. */
  Rpc.make("AskFirst", {
    payload: { owner: Schema.String, rule: Schema.String },
    error: Refused,
  }),
  /**
   * Removes the rule `id` of mine (owner `core`); nothing when there is none. The runs it left in
   * the queue are cancelled, saying it was deleted.
   */
  Rpc.make("DeleteRule", { payload: { id: Schema.String }, error: Refused }),
) {}
