import { SettingsRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { PluginSettingsTabs } from "../application/PluginSettingsTabs.ts"
import { Preferences } from "../application/Preferences.ts"
import { SettingsChecks } from "../application/SettingsChecks.ts"

/** The RPCs of Claude Code's settings file: handled apart, by their own service. */
export const CLAUDE_SETTINGS_RPCS = ["WatchClaudeSettings", "SetClaudeSettings"] as const

/**
 * `SettingsRpcs` but Claude Code's settings file (`CLAUDE_SETTINGS_RPCS`): each handler hands over
 * to its service.
 */
export const SettingsHandlers = SettingsRpcs.omit(...CLAUDE_SETTINGS_RPCS).toLayer(
  Effect.gen(function* () {
    const preferences = yield* Preferences
    const tabs = yield* PluginSettingsTabs
    const checks = yield* SettingsChecks
    return {
      WatchPreferences: () => preferences.changes,
      SetPreferences: ({ patch }) => preferences.set(patch),
      WatchPluginSettings: () => tabs.changes,
      SetPluginSettings: ({ plugin, values }) => tabs.save(plugin, values),
      SetPluginSecret: ({ plugin, name, value }) => tabs.setSecret(plugin, name, value),
      CheckPluginSettings: ({ plugin }) => checks.run(plugin),
    }
  }),
)
