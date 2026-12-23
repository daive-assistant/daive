import { defineWebPlugin } from "@daive/sdk/web"
import { CheckCheck, MessageCircleQuestionMark, MessageSquare, MessagesSquare } from "lucide-react"
import { SlackMessages } from "../messages.ts"
import { SlackPlugin, THREAD_KIND } from "../shared/index.ts"
import { waitingBadgeAtom } from "./data/slack.ts"
import { ConnectPage } from "./pages/ConnectPage.tsx"
import { SlackPage } from "./pages/SlackPage.tsx"
import { ThreadPage } from "./pages/ThreadPage.tsx"

export default defineWebPlugin(SlackPlugin, {
  pages: [
    { path: "/", component: SlackPage, title: SlackMessages.text("title"), layout: "fill" },
    { path: "/connect", component: ConnectPage, title: SlackMessages.text("connect.title") },
    { path: "/thread/:id", component: ThreadPage, title: SlackMessages.text("thread.title") },
  ],
  targetLooks: {
    [THREAD_KIND]: {
      icon: MessagesSquare,
      listPath: () => "/",
      stages: {
        waiting: { icon: MessageCircleQuestionMark },
        answered: { icon: CheckCheck },
        quiet: { icon: MessageSquare },
      },
    },
  },
  navigation: [
    {
      label: SlackMessages.text("nav.slack"),
      icon: MessagesSquare,
      category: "work",
      order: 25,
      path: "/",
      badge: waitingBadgeAtom,
    },
  ],
})
