import {
  type Issue,
  issueOf,
  type SecretStatus,
  type SettingsField,
  SettingsMessages,
  settingsIssues,
  Value,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

export type Values = Readonly<Record<string, Value>>

/** The fields kept in `settings.json`: every one but the secrets, which live in the vault. */
export const plainFields = (fields: ReadonlyArray<SettingsField>): ReadonlyArray<SettingsField> =>
  fields.filter((field) => field.type !== "secret")

/** The declared default of each field that has one. */
export const defaultsOf = (fields: ReadonlyArray<SettingsField>): Values =>
  Object.fromEntries(
    fields.flatMap((field) =>
      "default" in field && field.default !== undefined ? [[field.name, field.default]] : [],
    ),
  )

const isValue = Schema.is(Value)

/**
 * Why the values a project fixes for `plugin` (the options of its entry in `daive.config.ts`)
 * cannot stand, by field (`at`): a name the plugin does not declare, a secret (a secret lives in
 * the vault, never in a file the project commits), or a value that breaks its field's rules. The
 * first two kinds come first, and their message names the plugin and the field: the plugin's load
 * fails with the first issue's message.
 */
export const fixedIssues = (
  plugin: string,
  fields: ReadonlyArray<SettingsField>,
  options: Readonly<Record<string, unknown>>,
): ReadonlyArray<Issue> => {
  const named: Array<Issue> = []
  const judged: Record<string, Value> = {}
  const wrongType: Array<Issue> = []
  for (const [name, value] of Object.entries(options)) {
    const field = fields.find((one) => one.name === name)
    if (field === undefined) {
      named.push(issueOf(SettingsMessages.text("fixedUnknownField", { plugin, name }), name))
    } else if (field.type === "secret") {
      named.push(issueOf(SettingsMessages.text("fixedSecret", { plugin, name }), name))
    } else if (field.type === "origins") {
      named.push(issueOf(SettingsMessages.text("fixedMineAlone", { plugin, name }), name))
    } else if (!isValue(value)) {
      wrongType.push(issueOf(SettingsMessages.text("invalid"), name))
    } else {
      judged[name] = value
    }
  }
  const broken = settingsIssues(
    plainFields(fields).filter((field) => Object.hasOwn(judged, field.name)),
    judged,
    {},
  )
  return [...named, ...wrongType, ...broken]
}

/** The values a project fixes, once `fixedIssues` found none: each a `Value`. */
export const fixedValues = (options: Readonly<Record<string, unknown>>): Values =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => isValue(value))) as Values

/**
 * What a plugin's tab shows of its values: each plain field's fixed value, else its saved value,
 * else its default. Keys the plugin no longer declares stay in the file but are not shown.
 */
export const shownValues = (
  fields: ReadonlyArray<SettingsField>,
  saved: Values,
  fixed: Values = {},
): Values => {
  const defaults = defaultsOf(fields)
  return Object.fromEntries(
    plainFields(fields).flatMap((field) => {
      const value = Object.hasOwn(fixed, field.name)
        ? fixed[field.name]
        : Object.hasOwn(saved, field.name)
          ? saved[field.name]
          : defaults[field.name]
      return value === undefined ? [] : [[field.name, value]]
    }),
  )
}

/**
 * Why `patch` cannot be saved over `saved` for a plugin that declares `fields`, by field (`at`):
 * a name it does not declare, a secret (saved on its own, never with the rest), a field the
 * project fixes, or a value that breaks its field's rules. Only the fields of the patch are
 * judged: a value already in the file never blocks the save of another.
 */
export const patchIssues = (
  fields: ReadonlyArray<SettingsField>,
  saved: Values,
  patch: Values,
  fixed: Values = {},
): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  const judged = new Set<string>()
  for (const name of Object.keys(patch)) {
    const field = fields.find((one) => one.name === name)
    if (field === undefined) issues.push(issueOf(SettingsMessages.text("unknownField"), name))
    else if (field.type === "secret")
      issues.push(issueOf(SettingsMessages.text("secretApart"), name))
    else if (Object.hasOwn(fixed, name))
      issues.push(issueOf(SettingsMessages.text("fixedByProject"), name))
    else judged.add(name)
  }
  const merged = { ...shownValues(fields, saved, fixed), ...patch }
  return [
    ...issues,
    ...settingsIssues(plainFields(fields), merged, {}).filter(
      (issue) => issue.at !== undefined && judged.has(issue.at),
    ),
  ]
}

/** The issues a plugin's tab shows: every field, its secrets judged by whether they are set. */
export const tabIssues = (
  fields: ReadonlyArray<SettingsField>,
  values: Values,
  secrets: Readonly<Record<string, SecretStatus>>,
): ReadonlyArray<Issue> => settingsIssues(fields, values, secrets)
