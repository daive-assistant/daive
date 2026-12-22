import { defineWebPlugin } from "@daive/sdk/web"
import { Sparkles } from "lucide-react"
import { SkillsMessages } from "../messages.ts"
import { SkillsPlugin } from "../shared/plugin.ts"
import { SkillsPage } from "./pages/SkillsPage.tsx"

export default defineWebPlugin(SkillsPlugin, {
  pages: [{ path: "/", component: SkillsPage, title: SkillsMessages.text("page.title") }],
  navigation: [{ label: SkillsMessages.text("nav"), icon: Sparkles, order: 25 }],
})
