import type { CoreNavEntry } from "@daive/sdk/web"
import { Inbox } from "lucide-react"
import { deskBadgeAtom } from "./data/desk.ts"
import { DeskWebMessages } from "./messages.ts"

/** The desk, at the top, with the count of what waits for me. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: DeskWebMessages.text("title"),
    icon: Inbox,
    path: "/",
    category: "top",
    order: 10,
    badge: deskBadgeAtom,
  },
]
