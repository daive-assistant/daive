import { defineWebPlugin } from "@daive/sdk/web"
import { Hand } from "lucide-react"
import { HelloMessages } from "../messages.ts"
import { HelloPage } from "./HelloPage.tsx"

export default defineWebPlugin({
  pages: [{ path: "/", component: HelloPage, title: HelloMessages.text("title") }],
  navigation: [{ label: HelloMessages.text("title"), icon: Hand }],
})
