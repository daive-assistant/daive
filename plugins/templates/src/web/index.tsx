import { defineWebPlugin } from "@daive/sdk/web"
import { LayoutTemplate } from "lucide-react"
import { TemplatesMessages } from "../messages.ts"
import { TemplatesPlugin } from "../shared/plugin.ts"
import { TemplatesPage } from "./pages/TemplatesPage.tsx"

export default defineWebPlugin(TemplatesPlugin, {
  pages: [{ path: "/", component: TemplatesPage, title: TemplatesMessages.text("page.title") }],
  navigation: [{ label: TemplatesMessages.text("nav"), icon: LayoutTemplate, order: 55 }],
})
