import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { RunsWebMessages } from "./messages.ts"

const RunsPage = lazy(() => import("./pages/RunsPage.tsx"))
const RunPage = lazy(() => import("./pages/RunPage.tsx"))

/** The runs list and the page of a run; the sidebar's Runs leads to the list. */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/runs", page: RunsPage, title: RunsWebMessages.text("title") },
  { pattern: "/runs/:id", page: RunPage, title: RunsWebMessages.text("run") },
]
