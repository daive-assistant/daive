import { CORE_RULES_OWNER, TriggerRpcs } from "@daive/sdk/contracts"
import { Effect, Stream } from "effect"
import { Rules } from "../application/Rules.ts"
import { TriggerEngine } from "../application/TriggerEngine.ts"
import { firingsOf, sameFirings } from "../domain/rules.ts"

/**
 * `TriggerRpcs`: the rules and the latest firings, as `Rules` holds them; the rules I write myself,
 * owner `core` (a plugin's are its own to change), a deleted one's runs in the queue cancelled; and
 * whether any rule starts alone, which only I say.
 */
export const TriggerHandlers = TriggerRpcs.toLayer(
  Effect.gen(function* () {
    const rules = yield* Rules
    const engine = yield* TriggerEngine
    return TriggerRpcs.of({
      WatchAutomations: () => rules.view,
      // One rule's firings (or one owner's), not the latest of every rule.
      WatchFirings: (query) =>
        rules.firingsChanges.pipe(
          Stream.map((held) => firingsOf(held, query)),
          Stream.changesWith(sameFirings),
        ),
      SaveRule: ({ rule, alone }) => rules.save(CORE_RULES_OWNER, rule, alone),
      // Whether a rule starts alone is mine to say, whoever owns it.
      AllowAlone: ({ owner, rule, seen }) => rules.allow(owner, rule, seen),
      AskFirst: ({ owner, rule }) => rules.askFirst(owner, rule),
      DeleteRule: ({ id }) =>
        rules.remove(CORE_RULES_OWNER, id).pipe(Effect.andThen(engine.forget(CORE_RULES_OWNER))),
      // Whether a rule starts as a dry run, and what I looked at, are mine to say too.
      ListDryRuns: ({ owner, rule }) => engine.dryRuns(owner, rule),
      SeenDryRuns: ({ owner, rule, upTo }) => rules.seen(owner, rule, upTo),
      DryRunRule: ({ owner, rule }) => engine.dryRunAgain(owner, rule),
      // What a rule I write would have done: read, nothing launched.
      ListBacktest: ({ spec }) => engine.backtest(spec),
      DryRunOn: ({ owner, rule, event }) =>
        engine.dryRunOn(owner, rule, event).pipe(Effect.map((run) => ({ run: run.id }))),
    })
  }),
)
