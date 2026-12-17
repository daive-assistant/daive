import type { CoreRoute } from "@daive/sdk/web"
import { Zap } from "lucide-react"
import { lazy } from "react"
import { AutomationsWebMessages } from "./messages.ts"

const AutomationsPage = lazy(() => import("./pages/AutomationsPage.tsx"))
const RuleEditorPage = lazy(() => import("./pages/RuleEditorPage.tsx"))
const AutomationsSettingsTab = lazy(() => import("./pages/AutomationsSettingsTab.tsx"))

/**
 * The Automations page, the editor of one of mine (`/automations/new` before `/automations/:id`:
 * the first that matches wins), and their tab of Settings: the pause and the caps.
 */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/automations",
    page: AutomationsPage,
    title: AutomationsWebMessages.text("page.title"),
  },
  {
    pattern: "/automations/new",
    page: RuleEditorPage,
    title: AutomationsWebMessages.text("editor.newTitle"),
  },
  {
    pattern: "/automations/:id",
    page: RuleEditorPage,
    title: AutomationsWebMessages.text("editor.editTitle"),
  },
  {
    pattern: "/settings/automations",
    page: AutomationsSettingsTab,
    title: AutomationsWebMessages.text("limits.title"),
    settingsTab: { label: AutomationsWebMessages.text("limits.title"), order: 40, icon: Zap },
  },
]
