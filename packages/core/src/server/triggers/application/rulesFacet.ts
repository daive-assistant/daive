import type { RuleSpec } from "@daive/sdk/contracts"
import type * as Sdk from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import type { Preferences } from "../../settings/index.ts"
import type { Rules } from "./Rules.ts"

/**
 * A plugin's rule asks first, whatever mode it gives: "alone" is chosen by me, on a rule I save
 * myself (owner `core`), never by a plugin. Each of its firings waits for my go-ahead.
 */
const askingFirst = (spec: RuleSpec): RuleSpec => ({ ...spec, mode: "queue" })

/**
 * The SDK's `Rules` facet of the plugin `owner`: its own rules and firings only, saved under its
 * id and in `queue`; the guardrails as Settings › Automations holds them, each change once.
 */
export const rulesFacetOf = (
  rules: Rules["Service"],
  preferences: Preferences["Service"],
  owner: string,
): Sdk.Rules["Service"] => ({
  save: (rule) => rules.save(owner, askingFirst(rule)),
  replace: (specs) => rules.replace(owner, specs.map(askingFirst)),
  remove: (id) => rules.remove(owner, id),
  list: Effect.map(rules.list, (all) => all.filter((rule) => rule.owner === owner)),
  follow: (after) => rules.follow(owner, after),
  dismiss: (ids) => rules.dismiss(owner, ids),
  guardrails: preferences.changes.pipe(
    Stream.map((value) => value.automations),
    Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  ),
})
