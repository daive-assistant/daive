import type * as Sdk from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import type { Preferences } from "../../settings/index.ts"
import type { Rules } from "./Rules.ts"

/**
 * The SDK's `Rules` facet of the plugin `owner`: its own rules and firings only, saved under its
 * id; the guardrails as Settings › Automations holds them, each change once. It cannot say how a
 * rule starts: a new one asks me first, and one I let start alone keeps my yes, which holds for
 * what I saw (`Rules.allow`, mine alone to call).
 */
export const rulesFacetOf = (
  rules: Rules["Service"],
  preferences: Preferences["Service"],
  owner: string,
): Sdk.Rules["Service"] => ({
  save: (rule) => rules.save(owner, rule),
  replace: (specs) => rules.replace(owner, specs),
  remove: (id) => rules.remove(owner, id),
  list: Effect.map(rules.list, (all) => all.filter((rule) => rule.owner === owner)),
  follow: (after) => rules.follow(owner, after),
  dismiss: (ids) => rules.dismiss(owner, ids),
  guardrails: preferences.changes.pipe(
    Stream.map((value) => value.automations),
    Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  ),
})
