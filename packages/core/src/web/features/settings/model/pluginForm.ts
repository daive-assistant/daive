import {
  type Issue,
  issueText,
  type PluginSettingsState,
  type SecretStatus,
  settingsIssues,
  type Text,
  type Value,
} from "@daive/sdk/contracts"

/** What the person typed and has not saved: plain values, and secrets pasted. */
export interface PluginDraft {
  readonly values: Readonly<Record<string, Value>>
  readonly secrets: Readonly<Record<string, string>>
}

export const EMPTY_DRAFT: PluginDraft = { values: {}, secrets: {} }

const same = (a: Value | undefined, b: Value | undefined) => JSON.stringify(a) === JSON.stringify(b)

/** Whether the project fixes the field `name` (in its `daive.config.ts`): shown read only. */
export const isFixed = (state: PluginSettingsState, name: string): boolean =>
  state.fixed.includes(name)

/** The values the form shows: the saved ones, with what was typed over them. */
export const shownValues = (
  state: PluginSettingsState,
  draft: PluginDraft,
): Readonly<Record<string, Value>> => ({ ...state.values, ...draft.values })

/**
 * The patch `SetPluginSettings` receives: only the values that differ from the saved ones, never
 * one the project fixes.
 */
export const changedValues = (
  state: PluginSettingsState,
  draft: PluginDraft,
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    Object.entries(draft.values).filter(
      ([name, value]) => !isFixed(state, name) && !same(value, state.values[name]),
    ),
  )

/** The secrets pasted and not saved, by name: an empty paste is no change. */
export const pastedSecrets = (draft: PluginDraft): ReadonlyArray<readonly [string, string]> =>
  Object.entries(draft.secrets).filter(([, value]) => value.trim() !== "")

/** Whether something typed is not saved, a pasted secret included. */
export const isDirty = (state: PluginSettingsState, draft: PluginDraft): boolean =>
  Object.keys(changedValues(state, draft)).length > 0 || pastedSecrets(draft).length > 0

/** The first issue of each field, by its name, as words. */
export const issuesByField = (issues: ReadonlyArray<Issue>): Readonly<Record<string, Text>> => {
  const byField: Record<string, Text> = {}
  for (const issue of issues) {
    if (issue.at === undefined || byField[issue.at] !== undefined) continue
    byField[issue.at] = issueText(issue)
  }
  return byField
}

/**
 * What is wrong with the form as typed, by field: the rules of each field on the values shown,
 * a required secret unset and not pasted. Only the fields `touched` are judged, so that an
 * untouched form says nothing until it is saved; a field the project fixes is never judged here,
 * as nothing typed changes it.
 */
export const draftIssues = (
  state: PluginSettingsState,
  draft: PluginDraft,
  touched: ReadonlySet<string>,
): Readonly<Record<string, Text>> => {
  const secrets: Record<string, SecretStatus> = { ...state.secrets }
  for (const [name] of pastedSecrets(draft)) {
    secrets[name] = { set: true, hint: null, updatedAt: null }
  }
  const all = issuesByField(settingsIssues(state.fields, shownValues(state, draft), secrets))
  return Object.fromEntries(
    Object.entries(all).filter(([name]) => touched.has(name) && !isFixed(state, name)),
  )
}

/**
 * The fields that keep the form from being saved or tested, by label: what `settingsIssues` finds
 * on the values shown and the secrets, saved or pasted. Empty when the form can go.
 */
export const blockingFields = (
  state: PluginSettingsState,
  draft: PluginDraft,
): ReadonlyArray<Text> => {
  const all = draftIssues(state, draft, new Set(state.fields.map((field) => field.name)))
  return state.fields.flatMap((field) => (all[field.name] === undefined ? [] : [field.label]))
}

/** A plugin's tab, among those the server sends. */
export const tabOf = (
  states: ReadonlyArray<PluginSettingsState>,
  plugin: string,
): PluginSettingsState | undefined => states.find((state) => state.plugin === plugin)

/**
 * What a control gives, as a value the server accepts: text, number, boolean, a list of texts, or
 * `null` (a number field being typed, an empty choice).
 */
export const controlValue = (raw: unknown): Value => {
  if (raw === null || typeof raw === "string" || typeof raw === "boolean") return raw
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === "string")
  return null
}

/** The issues of the plain fields only: those that keep the values from being saved. */
export const valueIssues = (
  state: PluginSettingsState,
  draft: PluginDraft,
): Readonly<Record<string, Text>> => {
  const all = draftIssues(state, draft, new Set(state.fields.map((field) => field.name)))
  const secrets = new Set(
    state.fields.filter((field) => field.type === "secret").map((field) => field.name),
  )
  return Object.fromEntries(Object.entries(all).filter(([name]) => !secrets.has(name)))
}

/**
 * A fixed value as the read-only row shows it: a list joined by commas, a toggle as `on`/`off`
 * (the row's words), nothing for an empty one.
 */
export const fixedValueOf = (value: Value | undefined): string | boolean | null => {
  if (value === undefined || value === null) return null
  if (typeof value === "boolean") return value
  if (typeof value === "string") return value === "" ? null : value
  if (typeof value === "number") return String(value)
  if (Array.isArray(value)) {
    const items = value.filter((item): item is string => typeof item === "string")
    return items.length === 0 ? null : items.join(", ")
  }
  return JSON.stringify(value)
}
