import { defineWebPlugin } from "@daive/sdk/web"
import { Cable } from "lucide-react"
import { VaultMessages } from "../messages.ts"
import { Vault } from "../shared/plugin.ts"
import { BridgesPage } from "./BridgesPage.tsx"

export default defineWebPlugin(Vault, {
  pages: [{ path: "/", component: BridgesPage, title: VaultMessages.text("title") }],
  navigation: [{ label: VaultMessages.text("nav"), icon: Cable, order: 60 }],
})
