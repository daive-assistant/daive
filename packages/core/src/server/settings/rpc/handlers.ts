import { SettingsRpcs } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { ClaudeSettings } from "../application/ClaudeSettings.ts"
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

/** The RPCs of Claude Code's settings file (`CLAUDE_SETTINGS_RPCS`), handed over to its service. */
export const ClaudeSettingsHandlers = Layer.mergeAll(
  SettingsRpcs.toLayerHandler(
    "WatchClaudeSettings",
    Effect.gen(function* () {
      const claude = yield* ClaudeSettings
      return () => claude.changes
    }),
  ),
  SettingsRpcs.toLayerHandler(
    "SetClaudeSettings",
    Effect.gen(function* () {
      const claude = yield* ClaudeSettings
      return (input) => claude.set(input)
    }),
  ),
)
