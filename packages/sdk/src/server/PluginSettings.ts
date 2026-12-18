import { Context, type Effect, type Redacted, type Scope, type Stream } from "effect"
import type { CheckResult, Value } from "../contracts/index.ts"
import type { AnySettingRefs, SecretRef, SettingsValuesOf } from "../plugin/index.ts"

/** A plugin's "Test connection": a summary and facts, never a failure (a failed check is `ok: false`). */
export type SettingsCheck = Effect.Effect<CheckResult>

/** The plugin's own settings and secrets: another plugin's are out of reach. */
export class PluginSettings extends Context.Service<
  PluginSettings,
  {
    /**
     * The values of `settings` (its handle's, `settings.read(Plugin.settings)`), typed and never a
     * failure (`valuesOf`): a field never saved has its default, a field the project fixes (in its
     * `daive.config.ts`) has the project's value, a value that does not decode is its default.
     */
    readonly read: <R extends AnySettingRefs>(settings: R) => Effect.Effect<SettingsValuesOf<R>>
    /** Its values as the core keeps them, untyped, at once and on every change. */
    readonly changes: Stream.Stream<Readonly<Record<string, Value>>>
    /**
     * Its secrets' names and whether each is set, now and when one is set, replaced or cleared:
     * a new key is read at once. Never a value.
     */
    readonly secretsChanges: Stream.Stream<ReadonlyArray<string>>
    /** One of its secrets (`Plugin.settings.token`), never logged, never in `process.env`. */
    readonly secret: (secret: SecretRef) => Effect.Effect<Redacted.Redacted<string> | null>
    /** Its "Test connection", until the scope closes. */
    readonly registerCheck: (check: SettingsCheck) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/PluginSettings") {}
