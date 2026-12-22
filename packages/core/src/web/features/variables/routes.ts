import type { CoreRoute } from "@daive/sdk/web"
import { Variable } from "lucide-react"
import { lazy } from "react"
import { VariablesWebMessages } from "./messages.ts"

const VariablesTab = lazy(() => import("./pages/VariablesTab.tsx"))
const VariablePage = lazy(() => import("./pages/VariablePage.tsx"))

/** Settings › Variables, and the page of one. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/settings/variables",
    page: VariablesTab,
    title: VariablesWebMessages.text("title"),
    settingsTab: { label: VariablesWebMessages.text("title"), order: 46, icon: Variable },
  },
  {
    pattern: "/settings/variables/new",
    page: VariablePage,
    title: VariablesWebMessages.text("editor.newTitle"),
    layout: "fill",
  },
  {
    pattern: "/settings/variables/v/:name",
    page: VariablePage,
    title: VariablesWebMessages.text("title"),
    layout: "fill",
  },
]
