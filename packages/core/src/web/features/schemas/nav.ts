import type { CoreNavEntry } from "@daive/sdk/web"
import { Shapes } from "lucide-react"
import { SchemasWebMessages } from "./messages.ts"

/** Schemas, in Tooling: the shapes the inputs and outputs of my actions have. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: SchemasWebMessages.text("title"),
    icon: Shapes,
    path: "/schemas",
    category: "tooling",
    order: 60,
  },
]
