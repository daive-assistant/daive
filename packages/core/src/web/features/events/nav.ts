import type { CoreNavEntry } from "@daive/sdk/web"
import { Radio } from "lucide-react"
import { EventsWebMessages } from "./messages.ts"

/** Events, in Tooling: what happens, that my automations start on. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: EventsWebMessages.text("title"),
    icon: Radio,
    path: "/events",
    category: "tooling",
    order: 62,
  },
]
