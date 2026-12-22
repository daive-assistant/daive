/**
 * The Claude Code plugins I installed for myself, as Claude Code keeps them: their list
 * (`<Claude folder>/plugins/installed_plugins.json`) and which are off (`enabledPlugins` of
 * `<Claude folder>/settings.json`). Pure; neither file is Daive's, so each is read as it comes and
 * what does not read is left out.
 */

/** A Claude Code plugin whose skills are in all my sessions. */
export interface ClaudePlugin {
  /** Its id as Claude Code writes it: `<name>@<marketplace>`. */
  readonly id: string
  /** Its folder, absolute. */
  readonly directory: string
}

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : {}

/** `text` as JSON, `null` when it is not. */
export const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The plugin's own name in its id, which starts its commands when its manifest has none. */
export const pluginNameOfId = (id: string): string => id.split("@")[0] || id

/**
 * The plugins of `installed` that are on, by id: those installed for me in every project (a
 * project's own is only in its sessions). A plugin has one install, or a list of them, one per
 * scope.
 */
export const installedPlugins = (
  installed: unknown,
  settings: unknown,
): ReadonlyArray<ClaudePlugin> => {
  const enabled = recordOf(recordOf(settings).enabledPlugins)
  return Object.entries(recordOf(recordOf(installed).plugins))
    .flatMap(([id, installs]) => {
      if (enabled[id] === false) return []
      const mine = (Array.isArray(installs) ? installs : [installs])
        .map(recordOf)
        .find((one) => one.scope === undefined || one.scope === "user" || one.scope === "managed")
      const directory = mine?.installPath
      return typeof directory === "string" && directory.startsWith("/") ? [{ id, directory }] : []
    })
    .toSorted((a, b) => a.id.localeCompare(b.id, "en"))
}
