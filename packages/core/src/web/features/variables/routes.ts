import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { VariablesWebMessages } from "./messages.ts"

const VariablesPage = lazy(() => import("./pages/VariablesPage.tsx"))
const VariablePage = lazy(() => import("./pages/VariablePage.tsx"))

/** Tooling › Variables, and the page of one. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/variables",
    page: VariablesPage,
    title: VariablesWebMessages.text("title"),
  },
  {
    pattern: "/variables/new",
    page: VariablePage,
    title: VariablesWebMessages.text("editor.newTitle"),
    layout: "fill",
  },
  {
    pattern: "/variables/v/:name",
    page: VariablePage,
    title: VariablesWebMessages.text("title"),
    layout: "fill",
  },
]
