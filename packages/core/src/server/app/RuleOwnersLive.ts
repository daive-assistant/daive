import { CORE_RULES_OWNER } from "@daive/sdk/contracts"
import { Deferred, Effect, Layer } from "effect"
import { Plugins } from "../plugins/index.ts"
import { RuleOwners } from "../triggers/index.ts"

/**
 * The triggers' port `RuleOwners`, wired on the plugins. The plugins sit above the triggers in the
 * composition (a plugin's layer saves its rules), so `RuleOwnersLive` gives the port on an empty
 * holder and `FillRuleOwners`, above the plugins, fills it once they are loaded: a rule of a plugin
 * that fires before then waits the moment it takes.
 */
export class RuleOwnersHolder {
  readonly plugins = Deferred.makeUnsafe<Plugins["Service"]>()
}

export const RuleOwnersLive = (holder: RuleOwnersHolder) =>
  Layer.succeed(
    RuleOwners,
    RuleOwners.of({
      here: Effect.fn("app.RuleOwners.here")(function* (owner: string) {
        if (owner === CORE_RULES_OWNER) return true
        const plugins = yield* Deferred.await(holder.plugins)
        return (yield* plugins.list).some(
          (plugin) => plugin.manifest.id === owner && plugin.state === "active",
        )
      }),
    }),
  )

export const FillRuleOwners = (holder: RuleOwnersHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Deferred.succeed(holder.plugins, yield* Plugins)
    }),
  )
