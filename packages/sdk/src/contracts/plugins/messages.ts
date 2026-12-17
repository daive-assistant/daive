import { defineMessages } from "../../i18n/index.ts"
import type { Text } from "../values/Text.ts"
import type { NavCategory } from "./Manifest.ts"

/** What the plugins context says, namespace `core.plugins`. */
export const PluginsMessages = defineMessages("core.plugins", {
  en: {
    needsFailed: (p: { needs: string }) =>
      `It needs the plugin ${p.needs}, which could not be loaded.`,
    needsItself: (p: { through: string }) => `It needs itself, through ${p.through}.`,
    authoredReserved: (p: { id: string }) =>
      `Its id ${p.id} is the name of a folder a project keeps for itself: what I write with it would land there. Its author must give it another id.`,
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
