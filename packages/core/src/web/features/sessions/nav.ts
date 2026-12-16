import type { CoreNavEntry } from "@daive/sdk/web"
import { MessagesSquare } from "lucide-react"
import { waitingBadgeAtom } from "./data/sessions.ts"
import { SessionsWebMessages } from "./messages.ts"

export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: SessionsWebMessages.text("title"),
    icon: MessagesSquare,
    path: "/sessions",
    category: "claude",
    order: 10,
    match: "/sessions",
    badge: waitingBadgeAtom,
  },
]
