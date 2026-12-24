import { defineMessages, type Formatters } from "../../i18n/index.ts"
import type { Text } from "../values/Text.ts"
import type { NavCategory } from "./Manifest.ts"

/** What the plugins context says, namespace `core.plugins`. */
export const PluginsMessages = defineMessages("core.plugins", {
  en: {
    needsFailed: (p: { needs: string }) =>
      `It needs the plugin ${p.needs}, which could not be loaded.`,
    /** The state of a plugin I left on, while one it needs is off. */
    needsOff: (p: { needs: string }) => `It needs ${p.needs}, which is off.`,
    /** Turning a plugin on or off while something of it, or of one that depends on it, runs. */
    toggleBusy: (p: { first: string; more: number }) =>
      p.more === 0
        ? `${p.first} is still running: wait for its end or stop it, then try again.`
        : `${p.first} and ${p.more} more are still running: wait for their end or stop them, then try again.`,
    /** Reload of a plugin that is off. */
    reloadOff: "This plugin is off: its code is read again when it is turned on.",
    loadTimedOut: (p: { ms: number }, f: Formatters) =>
      `It did not finish loading within ${f.duration(p.ms)}: its server side may wait for something that never comes.`,
    needsItself: (p: { through: string }) => `It needs itself, through ${p.through}.`,
    sideDeclaredFor: (p: { side: string; declared: string; manifest: string }) =>
      `Its ${p.side} side is declared for ${p.declared}; its manifest says ${p.manifest}.`,
    sessionEditsUndeclared: (p: { id: string }) =>
      `The plugin ${p.id} does not declare that it reads the code Claude writes: its manifest lists "sessionEdits" under "reads".`,
    conversationsUndeclared: (p: { id: string }) =>
      `The plugin ${p.id} does not declare that it reads what is said in my sessions: its manifest lists "conversations" under "reads".`,
    authoredReserved: (p: { id: string }) =>
      `Its id ${p.id} is the name of a folder a project keeps for itself: what I write with it would land there. Its author must give it another id.`,
    /** The state of a plugin whose swap waits for what of it runs. */
    stateWaits: "Reload waits",
    /** The state of a plugin whose change did not load: its previous version runs. */
    statePrevious: "Previous version",
    reloadedAt: (p: { at: number; ms: number }, f: Formatters) =>
      `Reloaded at ${f.time(p.at)} in ${f.duration(p.ms)}`,
    reloadKept: (p: { error: string }) =>
      `My change did not load: ${p.error}. It runs its previous version.`,
    reloadHeld: (p: { first: string; more: number }) =>
      p.more === 0
        ? `It reloads once ${p.first} ends.`
        : `It reloads once ${p.first} and ${p.more} more end.`,
    reloadFailed: (p: { error: string }) =>
      `Neither my change nor its previous version loads: ${p.error}.`,
    storeChanged: "Its store's declaration changed: its rows are read again in full.",
    needsRestart: (p: { others: string }) =>
      `Other plugins use it (${p.others}): restart Daive to load it.`,
    notWatched: "Daive reloads a plugin only under daive dev or daive sandbox --watch.",
    /** Reload of a plugin that is not one of the project's own, or has no server side. */
    notReloadable: "This plugin does not reload in place: restart Daive to load it.",
    /** Restart Daive on a server no `daive` command watches. */
    restartNotWatched: "Daive restarts itself only under daive dev or daive sandbox --watch.",
    unknownPlugin: (p: { id: string }) => `The project lists no plugin ${p.id}.`,
    "category.claude": "Claude",
    "category.automations": "Automations",
    "category.work": "Work",
    "category.knowledge": "Knowledge",
    "category.interfaces": "Interfaces",
    "category.tooling": "Tooling",
    "category.contributing": "Contributing",
  },
})

/** The title of a category, in the words of the interface. */
export const categoryTitle = (category: NavCategory): Text =>
  PluginsMessages.text(`category.${category}`)
