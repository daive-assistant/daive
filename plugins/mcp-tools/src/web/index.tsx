import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import { literal } from "@daive/sdk/contracts"
import { defineWebPlugin, type PaletteItem } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { Wrench } from "lucide-react"
import { ToolsMessages } from "../messages.ts"
import { ToolsPlugin } from "../shared/plugin.ts"
import { toolsAtom, toolsBadgeAtom } from "./data/atoms.ts"
import { filterTools, labelOf } from "./model/tools.ts"
import { ToolPage } from "./pages/ToolPage.tsx"
import { ToolsPage } from "./pages/ToolsPage.tsx"
import { promoteRoute, toolRoute } from "./routes.ts"

/** The palette's entries for `query`: the tools that match it. */
const searchTools = Atom.family((query: string) =>
  Atom.map(toolsAtom, (result) =>
    AsyncResult.map(
      result,
      (state): ReadonlyArray<PaletteItem> =>
        filterTools(state.tools, query, "all", new Map()).map((tool) => ({
          key: `tool:${tool.name}`,
          title: literal(labelOf(tool)),
          meta: tool.name,
          icon: Wrench,
          keywords: [tool.name, tool.document?.description ?? ""],
          href: toolRoute(tool.name),
        })),
    ),
  ),
)

/** The web side of MCP Tools: the list of my tools and the page of one. */
export default defineWebPlugin(ToolsPlugin, {
  pages: [
    { path: "/", component: ToolsPage, title: ToolsMessages.text("page.title") },
    { path: "/t/:name", component: ToolPage, title: ToolsMessages.text("page.title") },
  ],
  navigation: [
    { label: ToolsMessages.text("nav"), icon: Wrench, order: 50, badge: toolsBadgeAtom },
  ],
  actionLinks: [
    {
      id: "mcp-tools.promote",
      kind: SCRIPT_KIND,
      label: ToolsMessages.text("script.promote"),
      icon: Wrench,
      route: promoteRoute,
    },
  ],
  palette: [
    {
      id: "mcp-tools.tools",
      group: ToolsMessages.text("palette.group"),
      icon: Wrench,
      minQuery: 1,
      search: searchTools,
    },
  ],
})
