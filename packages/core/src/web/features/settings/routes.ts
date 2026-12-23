import type { CoreRoute } from "@daive/sdk/web"
import { Bell, MessagesSquare, Palette, Sparkles } from "lucide-react"
import { lazy } from "react"
import { NotificationsWebMessages } from "../notifications/index.ts"
import { ClaudeWebMessages } from "./components/claude/messages.ts"
import { SettingsWebMessages } from "./messages.ts"

const SettingsRedirect = lazy(() => import("./pages/SettingsRedirect.tsx"))
const MovedFromSettings = lazy(() => import("./pages/MovedFromSettings.tsx"))
const InterfaceTab = lazy(() => import("./pages/InterfaceTab.tsx"))
const NotificationsTab = lazy(() => import("./pages/NotificationsTab.tsx"))
const SessionsTab = lazy(() => import("./pages/SessionsTab.tsx"))
const ClaudeTab = lazy(() => import("./pages/ClaudeTab.tsx"))
const PluginSettingsTab = lazy(() => import("./pages/PluginSettingsTab.tsx"))

const title = SettingsWebMessages.text("title")

/**
 * Settings and its tabs. A tab is a route with `settingsTab`; another feature adds its own from
 * its `routes.ts` (the Workspaces tabs are in `features/workspaces/routes.ts`). A plugin's tab is
 * listed by `SettingsFrame` from the plugins that run.
 */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/settings", page: SettingsRedirect, title },
  {
    pattern: "/settings/interface",
    page: InterfaceTab,
    title: SettingsWebMessages.text("interface"),
    settingsTab: { label: SettingsWebMessages.text("interface"), order: 10, icon: Palette },
  },
  {
    pattern: "/settings/notifications",
    page: NotificationsTab,
    title: NotificationsWebMessages.text("title"),
    settingsTab: { label: NotificationsWebMessages.text("title"), order: 20, icon: Bell },
  },
  {
    pattern: "/settings/sessions",
    page: SessionsTab,
    title: SettingsWebMessages.text("sessions"),
    settingsTab: {
      label: SettingsWebMessages.text("sessions"),
      order: 30,
      icon: MessagesSquare,
    },
  },
  {
    pattern: "/settings/claude",
    page: ClaudeTab,
    title: ClaudeWebMessages.text("title"),
    settingsTab: { label: ClaudeWebMessages.text("title"), order: 35, icon: Sparkles },
  },
  {
    pattern: "/settings/plugins/:id",
    page: PluginSettingsTab,
    title: SettingsWebMessages.text("plugin"),
  },
  ...["schemas", "variables"].flatMap((moved) => [
    { pattern: `/settings/${moved}`, page: MovedFromSettings, title },
    { pattern: `/settings/${moved}/*`, page: MovedFromSettings, title },
  ]),
]
