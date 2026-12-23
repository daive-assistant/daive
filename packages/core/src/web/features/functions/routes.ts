import type { CoreRoute } from "@daive/sdk/web"
import { SquareFunction } from "lucide-react"
import { lazy } from "react"
import { FunctionsWebMessages } from "./messages.ts"

const FunctionsTab = lazy(() => import("./pages/FunctionsTab.tsx"))

/** Settings › Functions. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/settings/functions",
    page: FunctionsTab,
    title: FunctionsWebMessages.text("title"),
    settingsTab: { label: FunctionsWebMessages.text("title"), order: 47, icon: SquareFunction },
  },
]
