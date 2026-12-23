import { Context, type Effect, type Scope, type Stream } from "effect"
import type { CheckResult, Value } from "../contracts/index.ts"
import type { AnySettingRefs, SecretRef, SettingsValuesOf } from "../plugin/index.ts"

/** A plugin's "Test connection": a summary and facts, never a failure (a failed check is `ok: false`). */
export type SettingsCheck = Effect.Effect<CheckResult>

/**
 * One of the plugin's secrets, to be named in the header of a request: never its value, which no
 * plugin gets. The vault puts it in place as the request leaves, for an address I accepted.
 */
export interface SecretHandle {
  readonly _tag: "SecretHandle"
  readonly name: string
  /** What stands for it in a header: `Bearer ${handle.placeholder}`. */
  readonly placeholder: string
}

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
     * The names of its secrets that are set, now and each time a request that names one may go
     * otherwise: a secret set, replaced or cleared, an address accepted, the vault locked or
     * unlocked.
     */
    readonly secretsChanges: Stream.Stream<ReadonlyArray<string>>
    /**
     * One of its secrets (`Plugin.settings.token`), to be named in a request; `null` when it is not
     * set. While the vault is locked nobody knows: it is given, and the request says why it fails.
     */
    readonly secret: (secret: SecretRef) => Effect.Effect<SecretHandle | null>
    /** Its "Test connection", until the scope closes. */
    readonly registerCheck: (check: SettingsCheck) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/PluginSettings") {}
