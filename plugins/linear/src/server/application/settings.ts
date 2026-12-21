import type { SettingsOf } from "@daive/sdk/plugin"
import { PluginSettings } from "@daive/sdk/server"
import { Effect } from "effect"
import { LinearPlugin } from "../../shared/index.ts"
import type { LinearConnection } from "../adapters/graphql.ts"

/** The settings as the plugin reads them (`shared/settings.ts`). */
export type LinearSettings = SettingsOf<typeof LinearPlugin>

/** The settings now: never a failure, a value that does not decode reads as its default. */
export const readSettings: Effect.Effect<LinearSettings, never, PluginSettings> = Effect.gen(
  function* () {
    return yield* (yield* PluginSettings).read(LinearPlugin.settings)
  },
)

/**
 * Where Linear answers and with what key, or `null` while the key is missing. The key is read from
 * the vault each time, and never kept.
 */
export const readConnection: Effect.Effect<LinearConnection | null, never, PluginSettings> =
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const { url } = yield* settings.read(LinearPlugin.settings)
    const key = yield* settings.secret(LinearPlugin.settings.apiKey)
    return key === null ? null : { url, key }
  })
