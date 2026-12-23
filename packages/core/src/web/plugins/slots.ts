import {
  type Contributed,
  type LoadedPlugin,
  lookSlotsOf,
  MENTION_PREFIX,
  type MentionProvider,
  type NotificationCardProps,
  type PluginSlots,
  type SettingsSectionProps,
  type ToolCardSpec,
  toolCardSpecOf,
} from "@daive/sdk/web"
import type { ComponentType } from "react"
import { inNamespace } from "./loaded.ts"

/**
 * The contributions of `plugins` merged into the slots the shell and the features read. Ids of
 * sidebar sections, target pages, palette groups, `@` shortcuts, `/` sources, session sides and
 * strips and run actions outside the plugin's namespace are left out and told to `report`, as is a tool card another plugin gave first, and a `@` prefix
 * that is not one or that starts like one given first. Pure: `PluginsProvider` calls it as
 * plugins come and go.
 */
export const mergeSlots = (
  plugins: ReadonlyArray<LoadedPlugin>,
  report: (message: string) => void,
): PluginSlots => {
  const toolCards = new Map<string, Contributed<ToolCardSpec>>()
  const notificationCards = new Map<string, Contributed<ComponentType<NotificationCardProps>>>()
  const settingsSections = new Map<string, ComponentType<SettingsSectionProps>>()

  for (const { id, web } of plugins) {
    for (const [tool, value] of Object.entries(web.toolCards ?? {})) {
      const first = toolCards.get(tool)
      if (first !== undefined) {
        report(`The plugin ${id} gives a card for ${tool}, which ${first.plugin} gave first.`)
        continue
      }
      toolCards.set(tool, { plugin: id, value: toolCardSpecOf(value) })
    }
    for (const [kind, value] of Object.entries(web.notificationCards ?? {})) {
      notificationCards.set(`${id}/${kind}`, { plugin: id, value })
    }
    if (web.settingsSection !== undefined) settingsSections.set(id, web.settingsSection)
  }

  const mentions: Array<Contributed<MentionProvider>> = []
  for (const { id, web } of plugins) {
    for (const provider of web.mentions ?? []) {
      const clash = mentions.find(
        (one) =>
          one.value.prefix.startsWith(provider.prefix) ||
          provider.prefix.startsWith(one.value.prefix),
      )
      if (!inNamespace(id, provider.id)) {
        report(
          `The plugin ${id} gives the @ shortcut "${provider.id}", outside its namespace: left out.`,
        )
      } else if (!MENTION_PREFIX.test(provider.prefix)) {
        report(`The plugin ${id} gives the @ prefix "${provider.prefix}", not one: left out.`)
      } else if (clash !== undefined) {
        report(
          `The plugin ${id} gives the @ prefix "${provider.prefix}", which clashes with "${clash.value.prefix}" of ${clash.plugin}: left out.`,
        )
      } else mentions.push({ plugin: id, value: provider })
    }
  }

  const all = <A>(pick: (plugin: LoadedPlugin) => ReadonlyArray<A> | undefined) =>
    plugins.flatMap((plugin) => (pick(plugin) ?? []).map((value) => ({ plugin: plugin.id, value })))

  /** What `pick` gives whose id is in the plugin's namespace; the others told as `what`. */
  const namespaced = <A extends { readonly id: string }>(
    what: string,
    pick: (web: LoadedPlugin["web"]) => ReadonlyArray<A> | undefined,
  ) =>
    all(({ id, web }) =>
      pick(web)?.filter((one) => {
        if (inNamespace(id, one.id)) return true
        report(`The plugin ${id} gives ${what} "${one.id}", outside its namespace: left out.`)
        return false
      }),
    )

  return {
    plugins,
    ...lookSlotsOf(plugins, report),
    pages: all(({ web }) => web.pages),
    navigation: all(({ web }) => web.navigation),
    navigationSections: namespaced("the sidebar section", (web) => web.navigationSections),
    toolCards,
    notificationCards,
    actionLinks: namespaced("the action link", (web) => web.actionLinks),
    targetPages: namespaced("the target pages", (web) => web.targetPages),
    sessionPanels: all(({ web }) => web.sessionPanels),
    sessionSides: namespaced("the session side", (web) => web.sessionSides),
    sessionStrips: namespaced("the session strip", (web) => web.sessionStrips),
    runActions: namespaced("the run action", (web) => web.runActions),
    palette: namespaced("the palette group", (web) => web.palette),
    mentions,
    completions: namespaced("the completions", (web) => web.composerCompletions),
    shortcuts: all(({ web }) => web.shortcuts),
    overlays: all(({ web }) => web.overlays),
    footer: all(({ web }) => web.footer),
    openSessionsLinks: all(({ web }) => web.openSessionsLinks),
    settingsSections,
    backgrounds: plugins.flatMap(({ id, web }) =>
      web.background === undefined ? [] : [{ plugin: id, value: web.background }],
    ),
  }
}
