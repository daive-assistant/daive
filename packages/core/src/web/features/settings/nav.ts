import type { CoreNavEntry } from "@daive/sdk/web"
import { Settings } from "lucide-react"
import { SettingsWebMessages } from "./messages.ts"

/** Settings, at the foot of the sidebar. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: SettingsWebMessages.text("title"),
    icon: Settings,
    path: "/settings",
    category: "bottom",
    order: 30,
    match: "/settings",
  },
]
