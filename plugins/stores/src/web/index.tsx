import { daiveToolName, defineWebPlugin, pluginRoute } from "@daive/sdk/web"
import { Database, Plus } from "lucide-react"
import { StoresMessages } from "../messages.ts"
import { StoresPlugin } from "../shared/plugin.ts"
import { menuAtom, paletteAtom } from "./data/atoms.ts"
import { CreatePage } from "./pages/CreatePage.tsx"
import { AddPage, EditPage } from "./pages/EditPage.tsx"
import { ItemPage } from "./pages/ItemPage.tsx"
import { ItemsPage } from "./pages/ItemsPage.tsx"
import { ListPage } from "./pages/ListPage.tsx"
import { SettingsPage } from "./pages/SettingsPage.tsx"
import { PATHS } from "./routes.ts"

const title = StoresMessages.text("list.title")
const cardOf = (tool: keyof typeof StoresPlugin.tools) => daiveToolName(StoresPlugin.id, tool)

export default defineWebPlugin(StoresPlugin, {
  pages: [
    { path: PATHS.list, component: ListPage, title },
    { path: PATHS.create, component: CreatePage, title: StoresMessages.text("create.title") },
    { path: PATHS.store, component: ItemsPage, title },
    { path: PATHS.settings, component: SettingsPage, title },
    { path: PATHS.add, component: AddPage, title },
    { path: PATHS.item, component: ItemPage, title },
    { path: PATHS.edit, component: EditPage, title },
  ],
  navigationSections: [
    {
      id: StoresPlugin.id,
      label: title,
      after: "work",
      entries: menuAtom,
      action: {
        label: StoresMessages.text("nav.create"),
        icon: Plus,
        to: pluginRoute(StoresPlugin.id, PATHS.create),
      },
    },
  ],
  palette: [{ id: StoresPlugin.id, group: title, icon: Database, search: paletteAtom }],
  toolCards: {
    [cardOf("list_stores")]: { label: StoresMessages.text("tool.list") },
    [cardOf("find_items")]: { label: StoresMessages.text("tool.find") },
    [cardOf("add_item")]: { label: StoresMessages.text("tool.add") },
    [cardOf("update_item")]: { label: StoresMessages.text("tool.update") },
    [cardOf("remove_item")]: { label: StoresMessages.text("tool.remove") },
  },
})
