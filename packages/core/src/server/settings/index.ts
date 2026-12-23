/**
 * The settings context: the preferences, the plugins' values (with the ones their project fixes),
 * the plugins' "Test connection", and Claude Code's user `settings.json`.
 */
import { Layer } from "effect"
import { ClaudeSettings } from "./application/ClaudeSettings.ts"
import { PluginSettingsStore } from "./application/PluginSettingsStore.ts"
import { PluginSettingsTabs } from "./application/PluginSettingsTabs.ts"
import { Preferences } from "./application/Preferences.ts"
import { SettingsChecks } from "./application/SettingsChecks.ts"

export {
  ClaudeSettings,
  type ClaudeSettingsSet,
  revisionOf,
} from "./application/ClaudeSettings.ts"
export { ClaudeSettingsRedaction } from "./application/ClaudeSettingsRedaction.ts"
export { PluginSettingsStore } from "./application/PluginSettingsStore.ts"
export { PluginSettingsTabs } from "./application/PluginSettingsTabs.ts"
export {
  Preferences,
  type PreferencesPatch,
  type PreferencesValue,
} from "./application/Preferences.ts"
export { CHECK_TIMEOUT, SettingsChecks } from "./application/SettingsChecks.ts"
export {
  defaultsOf,
  fixedIssues,
  fixedValues,
  patchIssues,
  shownValues,
  tabIssues,
} from "./domain/pluginValues.ts"
export { SETTINGS_FILE_NAME } from "./domain/settingsFile.ts"
export { CLAUDE_SETTINGS_RPCS, ClaudeSettingsHandlers, SettingsHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context. Still needs `Home`, the secrets' `Keeper`, `ChildEnv` and the
 * file system. `ClaudeSettingsRedaction`, which feeds the platform's `Redactor`, is wired by the
 * app beside it.
 */
export const SettingsLive = PluginSettingsTabs.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Preferences.layer,
      PluginSettingsStore.layer,
      SettingsChecks.layer,
      ClaudeSettings.layer,
    ),
  ),
)
