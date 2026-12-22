import { defineWebPlugin } from "@daive/sdk/web"
import { Wrench } from "lucide-react"
import { ToolsMessages } from "../messages.ts"
import { ToolsPlugin } from "../shared/plugin.ts"
import { ToolsPage } from "./pages/ToolsPage.tsx"

export default defineWebPlugin(ToolsPlugin, {
  pages: [{ path: "/", component: ToolsPage, title: ToolsMessages.text("page.title") }],
  navigation: [{ label: ToolsMessages.text("nav"), icon: Wrench, order: 50 }],
})
