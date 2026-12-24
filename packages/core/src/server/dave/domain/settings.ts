import type { PluginSettingsState, Preferences, SettingsField, Value } from "@daive/sdk/contracts"

/** One value that would change, as the card shows it. */
export interface Change {
  readonly name: string
  readonly before: Value | null
  readonly after: Value
}

/**
 * What Claude never changes of my preferences, even with my yes on a card: the mode it works in
 * itself. I choose it in my settings.
 */
const MINE_ALONE: ReadonlySet<string> = new Set(["sessions.permissionMode"])

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const isGroup = (value: unknown): value is Readonly<Record<string, Value>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Whether Dave may change the setting `field` of a plugin: neither a secret nor whom I trust. */
export const isDaveField = (field: SettingsField): boolean =>
  field.type !== "secret" && field.type !== "origins"

/**
 * What `values` changes of my preferences: a group (`sessions`) is given by the keys that change
 * alone, the others kept. `patch` is what `Preferences.set` takes; `mine`, what only I may change.
 */
export const preferenceChanges = (
  current: Preferences,
  values: Readonly<Record<string, Value>>,
): {
  readonly patch: Readonly<Record<string, Value>>
  readonly changes: ReadonlyArray<Change>
  readonly mine: ReadonlyArray<string>
} => {
  const now = current as unknown as Readonly<Record<string, Value>>
  const patch: Record<string, Value> = {}
  const changes: Array<Change> = []
  for (const [key, value] of Object.entries(values)) {
    const before = now[key] ?? null
    if (!isGroup(before) || !isGroup(value)) {
      patch[key] = value
      // A group replaced by something else is no change of its keys: `Preferences.set` refuses it.
      if (!same(before, value)) changes.push({ name: key, before, after: value })
      continue
    }
    patch[key] = { ...before, ...value }
    for (const [name, after] of Object.entries(value)) {
      if (!same(before[name] ?? null, after)) {
        changes.push({ name: `${key}.${name}`, before: before[name] ?? null, after })
      }
    }
  }
  return {
    patch,
    changes,
    mine: changes.map((one) => one.name).filter((one) => MINE_ALONE.has(one)),
  }
}

/** What `values` changes of a plugin's settings; `mine`: secrets, whom I trust, what the project fixes. */
export const pluginChanges = (
  state: PluginSettingsState,
  values: Readonly<Record<string, Value>>,
): { readonly changes: ReadonlyArray<Change>; readonly mine: ReadonlyArray<string> } => {
  const kept = new Set(state.fields.filter((one) => !isDaveField(one)).map((one) => one.name))
  return {
    changes: Object.entries(values)
      .filter(([name, after]) => !same(state.values[name] ?? null, after))
      .map(([name, after]) => ({ name, before: state.values[name] ?? null, after })),
    mine: Object.keys(values).filter((name) => kept.has(name) || state.fixed.includes(name)),
  }
}
