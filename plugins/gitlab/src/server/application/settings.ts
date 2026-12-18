import type { SettingsOf } from "@daive/sdk/plugin"
import { PluginSettings } from "@daive/sdk/server"
import { Effect } from "effect"
import { GitLabPlugin } from "../../shared/plugin.ts"
import type { Connection } from "../adapters/rest.ts"

/** The settings as the plugin reads them (`shared/settings.ts`). */
export type GitLabSettings = SettingsOf<typeof GitLabPlugin>

/** The settings now: never a failure, a value that does not decode reads as its default. */
export const readSettings: Effect.Effect<GitLabSettings, never, PluginSettings> = Effect.gen(
  function* () {
    return yield* (yield* PluginSettings).read(GitLabPlugin.settings)
  },
)

/**
 * Where to read, or `null` while the address or the token is missing. The token is read from the
 * vault each time, and never kept.
 */
export const readConnection: Effect.Effect<Connection | null, never, PluginSettings> = Effect.gen(
  function* () {
    const settings = yield* PluginSettings
    const { url } = yield* settings.read(GitLabPlugin.settings)
    const token = url === null ? null : yield* settings.secret(GitLabPlugin.settings.token)
    return url === null || token === null ? null : { url, token }
  },
)
