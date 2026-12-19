import { type ActionLook, defineWebPlugin } from "@daive/sdk/web"
import { FileTerminal, ScrollText } from "lucide-react"
import { ScriptMessages } from "../messages.ts"
import { ScriptsPlugin } from "../shared/plugin.ts"
import { scriptsBadgeAtom } from "./data/scripts.ts"
import { ScriptDraftPage, ScriptEditorPage } from "./pages/ScriptEditorPage.tsx"
import { ScriptsPage } from "./pages/ScriptsPage.tsx"
import { newRoute } from "./routes.ts"

/**
 * How the actions of the kind `script` look where the core draws them: a terminal's file. Keyed by
 * the action kind, which is global and this plugin's to register.
 */
const scriptActionLook: ActionLook = {
  icon: FileTerminal,
  tint: "violet",
  // The composer's empty `@run-` list offers it.
  create: { label: ScriptMessages.text("page.new"), path: newRoute() },
}

export default defineWebPlugin(ScriptsPlugin, {
  actionLooks: { script: scriptActionLook },
  pages: [
    { path: "/", component: ScriptsPage, title: ScriptMessages.text("page.title") },
    // One page: a new script's editor stays as it is when its draft is made and gets its address.
    {
      path: "/new",
      component: ScriptDraftPage,
      title: ScriptMessages.text("editor.newTitle"),
      layout: "fill",
      frame: "draft",
    },
    {
      path: "/d/:id",
      component: ScriptDraftPage,
      title: ScriptMessages.text("editor.newTitle"),
      layout: "fill",
      frame: "draft",
    },
    {
      path: "/s/:name",
      component: ScriptEditorPage,
      title: ScriptMessages.text("page.editor"),
      layout: "fill",
    },
  ],
  navigation: [
    { label: ScriptMessages.text("nav"), icon: ScrollText, order: 40, badge: scriptsBadgeAtom },
  ],
})
