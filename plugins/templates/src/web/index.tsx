import { daiveToolName, defineWebPlugin } from "@daive/sdk/web"
import { LayoutTemplate } from "lucide-react"
import { TemplatesMessages } from "../messages.ts"
import { TemplatesPlugin } from "../shared/plugin.ts"
import { FormWaitCard } from "./components/FormWaitCard.tsx"
import { RenderCard } from "./components/RenderCard.tsx"
import { PLUGIN_ID, templatesBadgeAtom } from "./data/atoms.ts"
import { DraftPage, TemplatePage } from "./pages/EditorPage.tsx"
import { TemplatesPage } from "./pages/TemplatesPage.tsx"

/** A compiled view at work, for the plugins that show one of my templates. */
export { TemplateFrame, type TemplateFrameProps } from "./components/TemplateFrame.tsx"

export default defineWebPlugin(TemplatesPlugin, {
  actionLooks: {
    template: { icon: LayoutTemplate, tint: "violet", WaitCard: FormWaitCard },
  },
  pages: [
    { path: "/", component: TemplatesPage, title: TemplatesMessages.text("page.title") },
    {
      path: "/d/:id",
      component: DraftPage,
      title: TemplatesMessages.text("editor.newTitle"),
      layout: "fill",
    },
    {
      path: "/t/:name",
      component: TemplatePage,
      title: TemplatesMessages.text("page.title"),
      layout: "fill",
    },
  ],
  toolCards: {
    // What the person must see without looking for it: the view shows at once.
    [daiveToolName(PLUGIN_ID, "render")]: {
      card: RenderCard,
      open: true,
      label: TemplatesMessages.text("tool.render"),
    },
    [daiveToolName(PLUGIN_ID, "list")]: { label: TemplatesMessages.text("tool.list") },
    [daiveToolName(PLUGIN_ID, "check")]: { label: TemplatesMessages.text("tool.check") },
  },
  navigation: [
    {
      label: TemplatesMessages.text("nav"),
      icon: LayoutTemplate,
      order: 55,
      badge: templatesBadgeAtom,
    },
  ],
})
