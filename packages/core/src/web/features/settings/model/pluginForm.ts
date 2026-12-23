import {
  type Issue,
  issueText,
  type PluginSettingsState,
  settingsIssues,
  type Text,
  type Value,
} from "@daive/sdk/contracts"

/** The values the person typed and has not saved. */
export type PluginDraft = Readonly<Record<string, Value>>

export const EMPTY_DRAFT: PluginDraft = {}

const same = (a: Value | undefined, b: Value | undefined) => JSON.stringify(a) === JSON.stringify(b)

/** Whether the project fixes the field `name` (in its `daive.config.ts`): shown read only. */
export const isFixed = (state: PluginSettingsState, name: string): boolean =>
  state.fixed.includes(name)

/** The values the form shows: the saved ones, with what was typed over them. */
export const shownValues = (
  state: PluginSettingsState,
  draft: PluginDraft,
): Readonly<Record<string, Value>> => ({ ...state.values, ...draft })

/**
 * The patch `SetPluginSettings` receives: only the values that differ from the saved ones, never
 * one the project fixes.
 */
export const changedValues = (
  state: PluginSettingsState,
  draft: PluginDraft,
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    Object.entries(draft).filter(
      ([name, value]) => !isFixed(state, name) && !same(value, state.values[name]),
    ),
  )

/** Whether something typed is not saved. */
export const isDirty = (state: PluginSettingsState, draft: PluginDraft): boolean =>
  Object.keys(changedValues(state, draft)).length > 0

/** Where the secret `name` is sent: the address it declares, or the setting that holds it. */
export const sentToOf = (
  state: PluginSettingsState,
  draft: PluginDraft,
  name: string,
): string | undefined => {
  const field = state.fields.find((one) => one.name === name)
  if (field?.type !== "secret" || field.sentTo === undefined) return undefined
  const value = shownValues(state, draft)[field.sentTo]
  if (typeof value === "string" && value !== "") return value
  return /^https?:/.test(field.sentTo) ? field.sentTo : undefined
}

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
 * a required secret unset. Only the fields `touched` are judged, so that an
 * untouched form says nothing until it is saved; a field the project fixes is never judged here,
 * as nothing typed changes it.
 */
export const draftIssues = (
  state: PluginSettingsState,
  draft: PluginDraft,
  touched: ReadonlySet<string>,
): Readonly<Record<string, Text>> => {
  const all = issuesByField(settingsIssues(state.fields, shownValues(state, draft), state.secrets))
  return Object.fromEntries(
    Object.entries(all).filter(([name]) => touched.has(name) && !isFixed(state, name)),
  )
}

/**
 * The fields that keep the form from being saved or tested, by label: what `settingsIssues` finds
 * on the values shown and the secrets. Empty when the form can go.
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

/**
 * The origins `patch` adds to those the tab holds: each is trust I give, so it is confirmed before
 * it is saved. One I take away is not.
 */
export const addedOrigins = (
  tab: PluginSettingsState,
  patch: Readonly<Record<string, Value>>,
): ReadonlyArray<string> =>
  tab.fields.flatMap((field) => {
    const next = patch[field.name]
    if (field.type !== "origins" || !Array.isArray(next)) return []
    const held = tab.values[field.name]
    const before = new Set(Array.isArray(held) ? held : [])
    return next.filter((item): item is string => typeof item === "string" && !before.has(item))
  })
