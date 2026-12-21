import { defineWebPlugin } from "@daive/sdk/web"
import { LayoutGrid } from "lucide-react"
import { MultiplexMessages } from "../messages.ts"
import { Multiplex } from "../shared/plugin.ts"
import { GlanceOverlay } from "./components/GlanceOverlay.tsx"
import { badgeAtom } from "./data/tiles.ts"
import { MultiplexPage } from "./pages/MultiplexPage.tsx"

export default defineWebPlugin(Multiplex, {
  pages: [
    {
      path: "/",
      component: MultiplexPage,
      title: MultiplexMessages.text("title"),
      layout: "fill",
    },
  ],
  navigation: [
    { label: MultiplexMessages.text("nav"), icon: LayoutGrid, order: 20, badge: badgeAtom },
  ],
  // `⌥1` to `⌥9` on every page: its keys are registered by the overlay, which holds the press.
  overlays: [GlanceOverlay],
  openSessionsLinks: [{ label: MultiplexMessages.text("openFromHeader"), icon: LayoutGrid }],
})
