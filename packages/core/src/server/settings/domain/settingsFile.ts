import {
  DEFAULT_PREFERENCES,
  type Issue,
  issueOf,
  Preferences,
  SettingsMessages,
  Value,
} from "@daive/sdk/contracts"
import { Option, Schema } from "effect"

/**
 * `settings.json` v1: the preferences and the plugins' values. Both are kept as raw JSON, so that
 * a key Daive does not know (a newer Daive's, a plugin no longer listed) is kept as the person
 * wrote it: the file is the truth.
 */
export const SettingsFileSchema = Schema.Struct({
  version: Schema.Literal(1),
  preferences: Schema.Record(Schema.String, Value),
  plugins: Schema.Record(Schema.String, Schema.Record(Schema.String, Value)),
})
export type SettingsFile = typeof SettingsFileSchema.Type

export const SETTINGS_FILE_NAME = "settings.json"
export const SETTINGS_FILE_VERSION = 1
export const EMPTY_SETTINGS: SettingsFile = { version: 1, preferences: {}, plugins: {} }

/** The top-level keys of the preferences. */
export const PREFERENCE_KEYS: ReadonlyArray<string> = Object.keys(Preferences.fields)

const isValue = Schema.is(Value)
const decodePreferences = Schema.decodeUnknownOption(Preferences)
const encodePreferences = Schema.encodeSync(Preferences)

/**
 * The preferences `stored` holds, key by key: a key missing or invalid in the file takes its
 * default, and the others are kept. A hand edit that breaks one key never resets the rest.
 */
export const resolvePreferences = (stored: Readonly<Record<string, Value>>): Preferences => {
  let accepted: Record<string, unknown> = { ...encodePreferences(DEFAULT_PREFERENCES) }
  for (const key of PREFERENCE_KEYS) {
    if (!Object.hasOwn(stored, key)) continue
    const candidate = { ...accepted, [key]: stored[key] }
    if (Option.isSome(decodePreferences(candidate))) accepted = candidate
  }
  return Option.getOrElse(decodePreferences(accepted), () => DEFAULT_PREFERENCES)
}

/** A patch of the preferences: what changes, or why it does not. */
export type PatchOutcome =
  | {
      readonly _tag: "Patched"
      readonly preferences: Preferences
      /** The encoded value of each key the patch replaces, to write over the stored ones. */
      readonly replaced: Readonly<Record<string, Value>>
    }
  | { readonly _tag: "Refused"; readonly issues: ReadonlyArray<Issue> }

/**
 * `patch` (top-level keys replaced) applied to `current`. Each key must be a preference, and the
 * value of each must be one: issues name the key (`at`). Nothing changes when one is wrong.
 */
export const patchPreferences = (
  current: Preferences,
  patch: Readonly<Record<string, Value>>,
): PatchOutcome => {
  const issues: Array<Issue> = []
  let accepted: Record<string, unknown> = { ...encodePreferences(current) }
  for (const [key, value] of Object.entries(patch)) {
    if (!PREFERENCE_KEYS.includes(key)) {
      issues.push(issueOf(SettingsMessages.text("unknownPreference"), key))
      continue
    }
    const candidate = { ...accepted, [key]: value }
    if (Option.isSome(decodePreferences(candidate))) accepted = candidate
    else issues.push(issueOf(SettingsMessages.text("invalid"), key))
  }
  if (issues.length > 0) return { _tag: "Refused", issues }
  const preferences = Option.getOrElse(decodePreferences(accepted), () => current)
  const encoded = new Map<string, unknown>(Object.entries(encodePreferences(preferences)))
  const replaced: Record<string, Value> = {}
  for (const key of Object.keys(patch)) {
    const value = encoded.get(key)
    replaced[key] = isValue(value) ? value : null
  }
  return { _tag: "Patched", preferences, replaced }
}
