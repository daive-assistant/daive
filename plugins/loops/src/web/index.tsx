import { defineWebPlugin } from "@daive/sdk/web"
import { Repeat } from "lucide-react"
import { LoopsPlugin } from "../shared/plugin.ts"
import { LoopPanel } from "./components/LoopPanel.tsx"
import { LoopPreview } from "./components/LoopPreview.tsx"
import { LoopWaitCard } from "./components/LoopWaitCard.tsx"

/**
 * The web side of loops: no page and no navigation, only how the `loop` kind looks: what will run
 * in the launch box (`Preview`: a number of the check's output becomes the goal). Its panel
 * comes first on a run's page, above the one conversation at work (`conversations: "latest"`).
 */
export default defineWebPlugin(LoopsPlugin, {
  actionLooks: {
    loop: {
      icon: Repeat,
      Preview: LoopPreview,
      RunPanel: LoopPanel,
      WaitCard: LoopWaitCard,
      runPage: { panelFirst: true, conversations: "latest" },
    },
  },
})
