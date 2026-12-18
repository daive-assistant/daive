import { AsyncResult, Atom } from "effect/reactivity"
import { type RuleView, ruleKeyOf } from "../contracts/index.ts"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * Every rule (mine and the plugins') with where each stands, and the latest firings of the engine
 * (`WatchAutomations`), followed live: one subscription for the app and its plugins. It only reads:
 * whether a rule starts alone is said by `AloneSwitch`, never by a plugin's own call.
 */
export const automationsAtom = watchAtom(DaiveClient, "WatchAutomations", undefined).pipe(
  Atom.keepAlive,
)

/**
 * The rule `<owner>/<id>` (`ruleKeyOf`) as the Automations page shows it: `undefined` while the
 * automations are read, `null` when there is none of that key (its plugin did not save it yet, or
 * it was removed).
 */
export const ruleViewAtom = Atom.family((key: string) =>
  Atom.make((get): RuleView | null | undefined => {
    const view = get(automationsAtom)
    if (!AsyncResult.isSuccess(view)) return undefined
    return view.value.rules.find((rule) => ruleKeyOf(rule) === key) ?? null
  }),
)
