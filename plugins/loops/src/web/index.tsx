import { defineWebPlugin } from "@daive/sdk/web"
import { Repeat } from "lucide-react"
import { LoopsPlugin } from "../shared/plugin.ts"
import { LoopPanel } from "./components/LoopPanel.tsx"
import { LoopWaitCard } from "./components/LoopWaitCard.tsx"

/**
 * The web side of loops: no page and no navigation, only how the `loop` kind looks. Its panel
 * comes first on a run's page, above the one conversation at work (`conversations: "latest"`).
 */
export default defineWebPlugin(LoopsPlugin, {
  actionLooks: {
    loop: {
      icon: Repeat,
      RunPanel: LoopPanel,
      WaitCard: LoopWaitCard,
      runPage: { panelFirst: true, conversations: "latest" },
    },
  },
})
