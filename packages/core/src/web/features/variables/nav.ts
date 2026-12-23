import type { CoreNavEntry } from "@daive/sdk/web"
import { Variable } from "lucide-react"
import { VariablesWebMessages } from "./messages.ts"

/** Variables, in Tooling: the constants my scripts, agents and workflows share. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: VariablesWebMessages.text("title"),
    icon: Variable,
    path: "/variables",
    category: "tooling",
    order: 65,
  },
]
