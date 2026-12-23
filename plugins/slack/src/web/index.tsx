import { defineWebPlugin } from "@daive/sdk/web"
import { MessagesSquare } from "lucide-react"
import { SlackMessages } from "../messages.ts"
import { SlackPlugin } from "../shared/index.ts"
import { ConnectPage } from "./pages/ConnectPage.tsx"

export default defineWebPlugin(SlackPlugin, {
  pages: [{ path: "/", component: ConnectPage, title: SlackMessages.text("connect.title") }],
  navigation: [
    {
      label: SlackMessages.text("nav.slack"),
      icon: MessagesSquare,
      category: "work",
      order: 25,
      path: "/",
    },
  ],
})
