import { ruleKeyOf } from "@daive/sdk/contracts"
import { Deferred, Effect, Layer } from "effect"
import { AloneStill } from "../runs/index.ts"
import { ActionsNow, Rules, whyNotAlone } from "../triggers/index.ts"

/**
 * The runs' port `AloneStill`, wired on the triggers' `Rules` and `ActionsNow`. The triggers sit
 * above the runs in the composition (their engine launches through the `Launcher`), so
 * `AloneStillLive` gives the port on an empty holder and `FillAloneStill`, above the triggers, fills
 * it once they exist: a run that leaves before then waits the moment it takes.
 */
export class AloneStillHolder {
  readonly rules = Deferred.makeUnsafe<{
    readonly rules: Rules["Service"]
    readonly actions: ActionsNow["Service"]
  }>()
}

export const AloneStillLive = (holder: AloneStillHolder) =>
  Layer.succeed(
    AloneStill,
    AloneStill.of({
      whyNot: Effect.fn("app.AloneStill.whyNot")(function* (key: string) {
        const { rules, actions } = yield* Deferred.await(holder.rules)
        const rule = (yield* rules.list).find((one) => ruleKeyOf(one) === key)
        return whyNotAlone(rule, rule === undefined ? null : yield* actions.get(rule.subject))
      }),
    }),
  )

export const FillAloneStill = (holder: AloneStillHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const filled = { rules: yield* Rules, actions: yield* ActionsNow }
      yield* Deferred.succeed(holder.rules, filled)
    }),
  )
