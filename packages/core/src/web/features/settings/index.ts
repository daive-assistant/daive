/**
 * Settings: the frame of its pages and their menu (other features add pages from their
 * `routes.ts` and render them in `SettingsFrame`, their own menu under their entry), the
 * preferences, the plugins' settings, and Claude Code's own settings file. The theme the
 * interface follows is the shell's.
 */
export { ClaudeWebMessages } from "./components/claude/messages.ts"
export { PluginReads } from "./components/PluginReads.tsx"
export { SessionModeSelect } from "./components/SessionModeSelect.tsx"
export { SettingsFrame, type SettingsFrameProps } from "./components/SettingsFrame.tsx"
export type { SettingsMenuGroup, SettingsMenuItem } from "./components/SettingsMenu.tsx"
export { usePluginTabs } from "./components/usePluginTabs.ts"
export { claudeSettingsAtom } from "./data/claudeSettings.ts"
export { pluginSettingsAtom } from "./data/pluginSettings.ts"
export { preferencesAtom, setPreferencesAtom } from "./data/preferences.ts"
export { SettingsWebMessages } from "./messages.ts"
export { permissionsOf } from "./model/claudeSettings.ts"
