import { CORE_RULES_OWNER, TriggerRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Rules } from "../application/Rules.ts"
import { TriggerEngine } from "../application/TriggerEngine.ts"

/**
 * `TriggerRpcs`: the rules and the latest firings, as `Rules` holds them; my go-ahead; the rules I
 * write myself, owner `core` (a plugin's are its own to change).
 */
export const TriggerHandlers = TriggerRpcs.toLayer(
  Effect.gen(function* () {
    const rules = yield* Rules
    const engine = yield* TriggerEngine
    return TriggerRpcs.of({
      WatchAutomations: () => rules.view,
      RunQueuedFiring: ({ id }) => engine.release(id),
      SaveRule: ({ rule }) => rules.save(CORE_RULES_OWNER, rule),
      DeleteRule: ({ id }) => rules.remove(CORE_RULES_OWNER, id),
      DismissFirings: ({ ids }) => rules.dismiss(CORE_RULES_OWNER, ids),
    })
  }),
)
