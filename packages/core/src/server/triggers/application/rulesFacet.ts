import type * as Sdk from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import type { Preferences } from "../../settings/index.ts"
import type { Rules } from "./Rules.ts"
import type { TriggerEngine } from "./TriggerEngine.ts"

/**
 * The SDK's `Rules` facet of the plugin `owner`: its own rules and firings only, saved under its
 * id; the guardrails as Settings › Automations holds them, each change once. It cannot say how a
 * rule starts but when it is new: it asks me first, or starts as a dry run (`RuleSpec.start`); one
 * I let start alone keeps my yes, which holds for what I saw (`Rules.allow`, mine alone to call),
 * and saving it again never changes how it starts (`savedRuleOf`). A rule it removes cancels the runs it left in the
 * queue; it withdraws only the runs its own rules launched, still in the queue.
 */
export const rulesFacetOf = (
  rules: Rules["Service"],
  engine: TriggerEngine["Service"],
  preferences: Preferences["Service"],
  owner: string,
): Sdk.Rules["Service"] => ({
  save: (rule) => rules.save(owner, rule),
  replace: (specs) => rules.replace(owner, specs).pipe(Effect.tap(() => engine.forget(owner))),
  remove: (id) => rules.remove(owner, id).pipe(Effect.andThen(engine.forget(owner))),
  list: Effect.map(rules.list, (all) => all.filter((rule) => rule.owner === owner)),
  follow: (after) => rules.follow(owner, after),
  withdraw: (ids) => engine.withdraw(owner, ids),
  guardrails: preferences.changes.pipe(
    Stream.map((value) => value.automations),
    Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  ),
})
