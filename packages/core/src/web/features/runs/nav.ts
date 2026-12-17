import type { CoreNavEntry } from "@daive/sdk/web"
import { Play } from "lucide-react"
import { runsBadgeAtom } from "./data/runs.ts"
import { RunsWebMessages } from "./messages.ts"

/** Runs, in Claude after Sessions, with the count of what runs or waits for me. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: RunsWebMessages.text("title"),
    icon: Play,
    path: "/runs",
    category: "claude",
    order: 20,
    match: "/runs",
    badge: runsBadgeAtom,
  },
]
