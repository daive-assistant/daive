import type { CoreNavEntry } from "@daive/sdk/web"
import { Zap } from "lucide-react"
import { waitingBadgeAtom } from "./data/automations.ts"
import { AutomationsWebMessages } from "./messages.ts"

/** Automations, in their category: the count of the launches that wait for my go-ahead. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: AutomationsWebMessages.text("page.title"),
    icon: Zap,
    path: "/automations",
    category: "automations",
    order: 10,
    match: "/automations",
    badge: waitingBadgeAtom,
  },
]
