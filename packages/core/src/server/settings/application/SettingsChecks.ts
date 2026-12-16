import { type CheckResult, Refused, SettingsMessages, type Text } from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Option, type Scope, Stream, SubscriptionRef } from "effect"

/** How long a plugin's "Test connection" may take. */
export const CHECK_TIMEOUT = "15 seconds"

/** A test that gave no result: what the panel says, with no fact. */
const failedWith = (summary: Text) =>
  Effect.map(
    Clock.currentTimeMillis,
    (checkedAt): CheckResult => ({ ok: false, summary, facts: [], checkedAt }),
  )

/**
 * The plugins' "Test connection": registered by the `PluginSettings` facet
 * (`registerCheck`) while the plugin runs, run on the saved values. A check that dies or takes more
 * than 15 s gives a failed result, never a broken RPC: the panel says so.
 */
export class SettingsChecks extends Context.Service<
  SettingsChecks,
  {
    /** Called by the plugin facet `PluginSettings.registerCheck`. */
    readonly register: (
      plugin: string,
      check: Effect.Effect<CheckResult>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** Runs it on the saved values, 15 s timeout; unreachable and refused differ in `summary`. */
    readonly run: (plugin: string) => Effect.Effect<CheckResult, Refused>
    /** The plugins that registered a check; now, then on every change. */
    readonly registered: Stream.Stream<ReadonlySet<string>>
  }
>()("@daive/core/server/settings/SettingsChecks") {
  static readonly layer = Layer.effect(
    SettingsChecks,
    Effect.gen(function* () {
      const checks = yield* SubscriptionRef.make<ReadonlyMap<string, Effect.Effect<CheckResult>>>(
        new Map(),
      )
      return SettingsChecks.of({
        register: Effect.fn("settings.SettingsChecks.register")(function* (
          plugin: string,
          check: Effect.Effect<CheckResult>,
        ) {
          const twice = yield* SubscriptionRef.modify(checks, (held) =>
            held.has(plugin)
              ? ([true, held] as const)
              : ([false, new Map(held).set(plugin, check)] as const),
          )
          if (twice) {
            return yield* Effect.die(
              new Error(`The plugin ${plugin} registers its connection test twice.`),
            )
          }
          yield* Effect.addFinalizer(() =>
            SubscriptionRef.update(checks, (held) => {
              const left = new Map(held)
              left.delete(plugin)
              return left
            }),
          )
        }),
        run: Effect.fn("settings.SettingsChecks.run")(function* (plugin: string) {
          const check = (yield* SubscriptionRef.get(checks)).get(plugin)
          if (check === undefined) {
            return yield* new Refused({ message: SettingsMessages.text("noCheck") })
          }
          const result = yield* Effect.timeoutOption(check, CHECK_TIMEOUT).pipe(
            Effect.map((found) => (Option.isSome(found) ? found.value : ("timedOut" as const))),
            // What the plugin's code said may hold what it read: it is not shown, nor logged.
            Effect.catchCause(() =>
              Effect.as(
                Effect.logWarning(`The connection test of the plugin ${plugin} died.`),
                "died" as const,
              ),
            ),
          )
          if (result === "timedOut")
            return yield* failedWith(SettingsMessages.text("checkTimedOut"))
          if (result === "died") return yield* failedWith(SettingsMessages.text("checkFailed"))
          return result
        }),
        registered: Stream.map(SubscriptionRef.changes(checks), (held) => new Set(held.keys())),
      })
    }),
  )
}
