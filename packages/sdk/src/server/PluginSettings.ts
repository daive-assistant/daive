import { Context, type Effect, type Redacted, type Schema, type Scope, type Stream } from "effect"
import type { CheckResult, Refused, Value } from "../contracts/index.ts"

/** A plugin's "Test connection": a summary and facts, never a failure (a failed check is `ok: false`). */
export type SettingsCheck = Effect.Effect<CheckResult>

/** The plugin's own settings and secrets: another plugin's are out of reach. */
export class PluginSettings extends Context.Service<
  PluginSettings,
  {
    /**
     * Its values, decoded with the plugin's own schema: a field never saved has its default, a
     * field the project fixes (in its `daive.config.ts`) has the project's value.
     */
    readonly read: <A>(schema: Schema.Codec<A, unknown>) => Effect.Effect<A, Refused>
    /** Its values as `read` gives them, at once and on every change. */
    readonly changes: Stream.Stream<Readonly<Record<string, Value>>>
    /**
     * Its secrets' names and whether each is set, now and when one is set, replaced or cleared:
     * a new key is read at once. Never a value.
     */
    readonly secretsChanges: Stream.Stream<ReadonlyArray<string>>
    /** One of its secrets, never logged, never in `process.env`. */
    readonly secret: (name: string) => Effect.Effect<Redacted.Redacted<string> | null>
    /** Its "Test connection", until the scope closes. */
    readonly registerCheck: (check: SettingsCheck) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/PluginSettings") {}
