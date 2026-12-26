import {
  actsAlone,
  type CatalogSnapshot,
  isPermissionField,
  launchableIn,
  type Permission,
  type PermissionGroup,
  type PermissionHolder,
  type PluginRead,
  type PluginSettingsState,
  type RuleView,
  ruleKeyOf,
  type SettingsField,
  type Text,
  type Value,
} from "@daive/sdk/contracts"

/** The words of a `Text`, and of a plugin's id: what the page shows, and what a search reads. */
export interface Words {
  readonly show: (text: Text) => string
  readonly pluginName: (plugin: string) => string
}

/** What a row of the page draws, and changes. */
export type RowBody =
  /** The permission mode of a new session. */
  | { readonly kind: "mode" }
  /** The rules of Claude Code's own settings file. */
  | { readonly kind: "claudeRules" }
  /** What Claude does on the outside services: each asks, always. */
  | { readonly kind: "operations"; readonly plugins: ReadonlyArray<string>; readonly count: number }
  | {
      readonly kind: "setting"
      readonly tab: PluginSettingsState
      readonly field: SettingsField
      readonly value: Value
    }
  | {
      readonly kind: "holder"
      readonly owner: string
      readonly book: string
      readonly holder: PermissionHolder
      /** Its permissions to show: those the search found, or all of them. */
      readonly found: boolean
    }
  | { readonly kind: "rule"; readonly rule: RuleView; readonly action: string }
  /** What a plugin reads of my sessions. */
  | { readonly kind: "reads"; readonly plugin: string; readonly reads: ReadonlyArray<PluginRead> }
  | { readonly kind: "secrets" }

export interface PermissionRow {
  readonly key: string
  readonly title: string
  /** What a search reads: its title, and all it says. */
  readonly words: string
  /** Something of it acts without asking me now. */
  readonly alone: boolean
  /** It asks me until I review it. */
  readonly review: boolean
  readonly body: RowBody
}

export interface PermissionSection {
  readonly id: string
  readonly title: string
  readonly help: string
  /** The plugin it comes from. */
  readonly plugin?: string
  readonly rows: ReadonlyArray<PermissionRow>
  /** How many more of its kind do nothing outside Daive, and so ask nothing. */
  readonly quiet: number
}

/** The permission modes of a session that let Claude act without asking me. */
const ALONE_MODES: ReadonlyArray<unknown> = ["acceptEdits", "auto"]

export const modeActsAlone = (mode: unknown): boolean => ALONE_MODES.includes(mode)

const byTitle = (a: PermissionRow, b: PermissionRow): number => a.title.localeCompare(b.title)

const wordsOf = (...said: ReadonlyArray<string | undefined>): string =>
  said.filter((one) => one !== undefined).join(" ")

/** The section of a book: those that wait for my review first, then by name. */
export const sectionOfGroup = (
  { owner, book, label, help, holders }: PermissionGroup,
  { show }: Words,
): PermissionSection => {
  const rows = holders.flatMap((holder): ReadonlyArray<PermissionRow> => {
    if (holder.permissions.length === 0) return []
    const title = show(holder.label)
    return [
      {
        key: holder.id,
        title,
        words: wordsOf(
          title,
          holder.id,
          ...holder.permissions.flatMap((one) => [show(one.label), one.detail]),
        ),
        alone: holder.permissions.some((one) => actsAlone(holder, one)),
        review: holder.review !== undefined,
        body: { kind: "holder", owner, book, holder, found: false },
      },
    ]
  })
  return {
    id: `${owner}.${book}`,
    title: show(label),
    help: show(help),
    ...(owner === "core" ? {} : { plugin: owner }),
    rows: rows.toSorted((a, b) => Number(b.review) - Number(a.review) || byTitle(a, b)),
    quiet: holders.length - rows.length,
  }
}

/** Whether a setting that is a permission lets something act without asking me now. */
const settingActsAlone = (field: SettingsField, value: Value): boolean =>
  field.type === "origins"
    ? Array.isArray(value) && value.length > 0
    : field.type === "select" && modeActsAlone(value)

/** The settings of the plugins that say what each may do, by plugin. */
export const settingRows = (
  tabs: ReadonlyArray<PluginSettingsState>,
  { show, pluginName }: Words,
): ReadonlyArray<PermissionRow> =>
  tabs
    .flatMap((tab) =>
      tab.fields.filter(isPermissionField).map((field): PermissionRow => {
        const value = tab.values[field.name] ?? null
        const title = pluginName(tab.plugin)
        return {
          key: `${tab.plugin}.${field.name}`,
          title,
          words: wordsOf(
            title,
            show(field.label),
            ...(Array.isArray(value) ? value.filter((one) => typeof one === "string") : []),
          ),
          alone: settingActsAlone(field, value),
          review: false,
          body: { kind: "setting", tab, field, value },
        }
      }),
    )
    .toSorted(byTitle)

/** The automations, those whose yes no longer holds first. */
export const ruleRows = (
  rules: ReadonlyArray<RuleView>,
  catalog: CatalogSnapshot | null,
  { show, pluginName }: Words,
): ReadonlyArray<PermissionRow> =>
  rules
    .map((rule): PermissionRow => {
      const title = rule.name.trim() === "" ? rule.id : rule.name
      const found = catalog === null ? null : launchableIn(catalog, rule.subject)
      const action = found == null ? rule.subject.name : show(found.label)
      return {
        key: ruleKeyOf(rule),
        title,
        words: wordsOf(title, action, rule.owner === "core" ? undefined : pluginName(rule.owner)),
        alone: rule.enabled && rule.standing === "alone",
        review: rule.standing === "changed",
        body: { kind: "rule", rule, action },
      }
    })
    .toSorted((a, b) => Number(b.review) - Number(a.review) || byTitle(a, b))

/** What the page keeps. */
export const KEEPS = ["all", "alone", "review"] as const
export type Keep = (typeof KEEPS)[number]

export interface PermissionFilter {
  readonly query: string
  readonly keep: Keep
}

const keeps = (row: PermissionRow, keep: Keep): boolean =>
  keep === "all" || (keep === "alone" ? row.alone : row.review)

/**
 * The sections with the rows `filter` keeps: every word asked is in a row or in its section's
 * title. A row found by something it holds, and not by its name, opens on it (`found`).
 */
export const filterSections = (
  sections: ReadonlyArray<PermissionSection>,
  { query, keep }: PermissionFilter,
): ReadonlyArray<PermissionSection> => {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean)
  const among = (said: string) => asked.every((word) => said.toLowerCase().includes(word))
  const filtered = asked.length > 0 || keep !== "all"
  return sections.flatMap((section) => {
    const rows = section.rows.flatMap((row): ReadonlyArray<PermissionRow> => {
      if (!keeps(row, keep) || !among(`${section.title} ${row.words}`)) return []
      return asked.length > 0 &&
        row.body.kind === "holder" &&
        !among(`${section.title} ${row.title}`)
        ? [{ ...row, body: { ...row.body, found: true } }]
        : [row]
    })
    if (rows.length === 0 && (filtered || section.quiet === 0)) return []
    return [{ ...section, rows, quiet: filtered ? 0 : section.quiet }]
  })
}

/** How many rows each filter keeps. */
export const countsOf = (
  sections: ReadonlyArray<PermissionSection>,
): Readonly<Record<Keep, number>> => {
  const rows = sections.flatMap((section) => section.rows)
  return {
    all: rows.length,
    alone: rows.filter((row) => row.alone).length,
    review: rows.filter((row) => row.review).length,
  }
}

/** The permissions of `holder` that can be set together: those not locked, with the same options. */
export const settableTogether = (holder: PermissionHolder): ReadonlyArray<Permission> => {
  const open = holder.permissions.filter((one) => one.locked === undefined)
  const valuesOf = (one: Permission) => one.options.map(({ value }) => value).join(" ")
  const [first] = open
  return first !== undefined && open.every((one) => valuesOf(one) === valuesOf(first)) ? open : []
}

/** The one value they all have, or `null` when they differ. */
export const commonValue = (permissions: ReadonlyArray<Permission>): string | null => {
  const [first] = permissions
  return first !== undefined && permissions.every((one) => one.value === first.value)
    ? first.value
    : null
}
