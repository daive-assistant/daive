import { defineWebPlugin } from "@daive/sdk/web"
import { Repeat } from "lucide-react"
import { LoopsMessages } from "../messages.ts"
import { LoopsPlugin } from "../shared/plugin.ts"
import { LoopPanel } from "./components/LoopPanel.tsx"
import { LoopPreview } from "./components/LoopPreview.tsx"
import { LoopWaitCard } from "./components/LoopWaitCard.tsx"
import { waitingBadgeAtom } from "./data/atoms.ts"
import { KeptLoopPage, NewLoopPage } from "./pages/LoopFormPage.tsx"
import { LoopsPage } from "./pages/LoopsPage.tsx"
import { newRoute } from "./routes.ts"

/**
 * The web side of loops: the list of my loops, the form of one (new, or one I keep), and how the
 * `loop` kind looks: what will run in the launch box (`Preview`: a number of the check's output becomes the goal). Its panel
 * comes first on a run's page, which is a loop's own page, above the one conversation at work (`conversations: "latest"`).
 */
export default defineWebPlugin(LoopsPlugin, {
  actionLooks: {
    loop: {
      icon: Repeat,
      tint: "aqua",
      create: { label: LoopsMessages.text("page.new"), path: newRoute() },
      Preview: LoopPreview,
      RunPanel: LoopPanel,
      WaitCard: LoopWaitCard,
      runPage: { panelFirst: true, conversations: "latest" },
    },
  },
  pages: [
    { path: "/", component: LoopsPage, title: LoopsMessages.text("page.title") },
    { path: "/new", component: NewLoopPage, title: LoopsMessages.text("page.new") },
    { path: "/l/:name", component: KeptLoopPage, title: LoopsMessages.text("page.title") },
  ],
  navigation: [
    { label: LoopsMessages.text("nav"), icon: Repeat, order: 37, badge: waitingBadgeAtom },
  ],
})
