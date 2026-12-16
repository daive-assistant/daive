/**
 * The settings context: the preferences, the plugins' values (with the ones their project fixes),
 * secrets over the `Vault` port, the plugins' "Test connection", and Claude Code's user
 * `settings.json`.
 */
import { Layer } from "effect"
import { ClaudeSettings } from "./application/ClaudeSettings.ts"
import { PluginSettingsStore } from "./application/PluginSettingsStore.ts"
import { PluginSettingsTabs } from "./application/PluginSettingsTabs.ts"
import { Preferences } from "./application/Preferences.ts"
import { Secrets } from "./application/Secrets.ts"
import { SettingsChecks } from "./application/SettingsChecks.ts"

export { FileVault, SECRETS_FILE_MODE, SECRETS_FILE_NAME } from "./adapters/FileVault.ts"
export { MemoryVault } from "./adapters/MemoryVault.ts"
export {
  ClaudeSettings,
  type ClaudeSettingsSet,
  claudeConfigDirOf,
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
export { type SecretEntry, Secrets } from "./application/Secrets.ts"
export { SecretsRedaction } from "./application/SecretsRedaction.ts"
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
export { Vault, type VaultEntry, VaultError } from "./ports/Vault.ts"
export { CLAUDE_SETTINGS_RPCS, ClaudeSettingsHandlers, SettingsHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context. Still needs `Home`, the `Vault` port, `ChildEnv` and the file
 * system. The `Redactor`'s feeds, `SecretsRedaction` and `ClaudeSettingsRedaction`, need the
 * platform's `Redactor` and are wired by the app beside it.
 */
export const SettingsLive = PluginSettingsTabs.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Preferences.layer,
      PluginSettingsStore.layer,
      Secrets.layer,
      SettingsChecks.layer,
      ClaudeSettings.layer,
    ),
  ),
)
