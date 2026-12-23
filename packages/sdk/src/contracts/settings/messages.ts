import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * The issues of a plugin's settings (`settingsIssues`), of the values a project fixes for them, of
 * preferences and of Claude Code's settings; namespace `core.settings`.
 */
export const SettingsMessages = defineMessages("core.settings", {
  en: {
    required: "This field is required.",
    pattern: "This value does not have the expected format.",
    url: "This is not an http(s) address.",
    range: (p: { min: number; max: number }, f: Formatters) =>
      `A value between ${f.number(p.min)} and ${f.number(p.max)} is expected.`,
    min: (p: { min: number }, f: Formatters) =>
      `A value of at least ${f.number(p.min)} is expected.`,
    max: (p: { max: number }, f: Formatters) =>
      `A value of at most ${f.number(p.max)} is expected.`,
    option: "This value is not one of the offered choices.",
    origin: "Each one is an origin, with nothing after it: https://example.com",
    invalid: "This value does not have the expected type.",
    unknownPreference: "This preference does not exist.",
    preferencesRefused: "Daive did not save these preferences.",
    noCheck: "This plugin offers no connection test.",
    checkTimedOut: "The connection test did not answer within 15 seconds.",
    checkFailed: "The connection test stopped on an error.",
    pluginSettingsRefused: "Daive did not save these settings.",
    unknownField: "This plugin has no such setting.",
    secretApart: "This setting is a secret: it is kept in the vault.",
    unknownPlugin: "The project lists no such plugin.",
    fixedByProject: "The project sets this value: change it in its daive.config.ts.",
    fixedUnknownField: (p: { plugin: string; name: string }) =>
      `The project sets ${p.name} for the plugin ${p.plugin}, which has no such setting.`,
    fixedMineAlone: (p: { plugin: string; name: string }) =>
      `The plugin ${p.plugin} lets the person alone set ${p.name}: a project cannot fix it.`,
    fixedSecret: (p: { plugin: string; name: string }) =>
      `The project sets ${p.name} for the plugin ${p.plugin}, but it is a secret: secrets are kept in the vault, never in a project's files.`,
    fixedInvalid: (p: { plugin: string; name: string }) =>
      `The project sets ${p.name} for the plugin ${p.plugin} to a value that setting refuses: change it in the project's daive.config.ts.`,
    claudeSettingsChanged: "The file changed since. I read it again: make the change again.",
    claudeSettingsBroken:
      "The file is not a valid JSON object: fix it in an editor, then come back here.",
    claudeSettingsWriteFailed: "Daive could not write Claude Code's settings file.",
    claudeSettingsEmptySecret: (p: { name: string }) => `The value of ${p.name} is empty.`,
  },
})
