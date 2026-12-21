import { defineWebPlugin } from "@daive/sdk/web"
import { LayoutGrid } from "lucide-react"
import { MultiplexMessages } from "../messages.ts"
import { Multiplex } from "../shared/plugin.ts"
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
  openSessionsLinks: [{ label: MultiplexMessages.text("openFromHeader"), icon: LayoutGrid }],
})
