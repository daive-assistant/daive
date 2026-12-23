import { daiveToolName, defineWebPlugin, pluginRoute } from "@daive/sdk/web"
import { PanelsTopLeft, Plus } from "lucide-react"
import { PagesMessages } from "../messages.ts"
import { PagesPlugin } from "../shared/plugin.ts"
import { menuAtom, paletteAtom, targetPagesAtom } from "./data/atoms.ts"
import { CreatePage } from "./pages/CreatePage.tsx"
import { DraftPage } from "./pages/DraftPage.tsx"
import { ListPage } from "./pages/ListPage.tsx"
import { OpenPage } from "./pages/OpenPage.tsx"
import { SettingsPage } from "./pages/SettingsPage.tsx"
import { PATHS } from "./routes.ts"

export default defineWebPlugin(PagesPlugin, {
  pages: [
    { path: PATHS.list, component: ListPage, title: PagesMessages.text("list.title") },
    { path: PATHS.create, component: CreatePage, title: PagesMessages.text("create.title") },
    { path: PATHS.page, component: OpenPage, title: PagesMessages.text("list.title") },
    { path: PATHS.settings, component: SettingsPage, title: PagesMessages.text("edit.settings") },
    {
      path: PATHS.draft,
      component: DraftPage,
      title: PagesMessages.text("draft.new"),
      layout: "fill",
    },
  ],
  navigationSections: [
    {
      id: PagesPlugin.id,
      label: PagesMessages.text("nav"),
      after: "work",
      entries: menuAtom,
      action: {
        label: PagesMessages.text("nav.create"),
        icon: Plus,
        to: pluginRoute(PagesPlugin.id, PATHS.create),
      },
    },
  ],
  targetPages: [{ id: PagesPlugin.id, label: PagesMessages.text("nav"), pages: targetPagesAtom }],
  palette: [
    {
      id: PagesPlugin.id,
      group: PagesMessages.text("nav"),
      icon: PanelsTopLeft,
      search: paletteAtom,
    },
  ],
  toolCards: {
    [daiveToolName(PagesPlugin.id, "find_parts")]: {
      label: PagesMessages.text("tool.findParts"),
    },
    [daiveToolName(PagesPlugin.id, "check")]: { label: PagesMessages.text("tool.check") },
  },
})
