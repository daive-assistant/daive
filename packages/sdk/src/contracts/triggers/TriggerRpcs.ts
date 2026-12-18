import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { AutomationsView, Rule, RuleSpec } from "./Rule.ts"

/**
 * The firing engine, as the Automations page reads it: every rule and what came of its events, my
 * go-ahead to a firing that waits, and the rules I write there myself (owner `core`). A rule a
 * plugin saved is shown with a link to its editor and cannot be changed here, but whether it starts
 * alone is mine to say, on any rule (`AllowAlone`, `AskFirst`): no plugin says it. The guardrails
 * are preferences (`Preferences.automations`).
 */
export class TriggerRpcs extends RpcGroup.make(
  /** Every rule and the latest firings: then on each change. */
  Rpc.make("WatchAutomations", { success: AutomationsView, stream: true }),
  /**
   * My go-ahead to the firing `id` that waits: its rule, as it is now, launches on its event,
   * as a launch of mine. Refused with why when it cannot (gone, no longer waiting, its rule or its event
   * gone, a plan that needs me).
   */
  Rpc.make("RunQueuedFiring", {
    payload: { id: Schema.String },
    success: Schema.Struct({ run: Schema.String }),
    error: Refused,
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
  /** Removes the rule `id` of mine (owner `core`); nothing when there is none. */
  Rpc.make("DeleteRule", { payload: { id: Schema.String }, error: Refused }),
  /**
   * The firings `ids` that still wait for my go-ahead no longer do, whoever's rule they came of
   * (the page drains every queue): settled `skipped`, their note saying I dismissed them; a
   * plugin reads it through `Rules.follow`. One that no longer waits is left as it is.
   */
  Rpc.make("DismissFirings", { payload: { ids: Schema.Array(Schema.String) }, error: Refused }),
) {}
