import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { RunsWebMessages } from "./messages.ts"

const RunsPage = lazy(() => import("./pages/RunsPage.tsx"))
const RunPage = lazy(() => import("./pages/RunPage.tsx"))

/** One page for both tabs of a run: switching keeps it as it was. */
const frame = "/runs/:id"

/**
 * The runs list and the page of a run, on its Run or its Review tab (`/runs/:id/review`); the
 * sidebar's Runs leads to the list.
 */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/runs", page: RunsPage, title: RunsWebMessages.text("title") },
  { pattern: "/runs/:id", page: RunPage, title: RunsWebMessages.text("run"), frame },
  { pattern: "/runs/:id/review", page: RunPage, title: RunsWebMessages.text("review"), frame },
]
