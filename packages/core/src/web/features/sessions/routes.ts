import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { SessionsWebMessages } from "./messages.ts"

const SessionsPage = lazy(() => import("./pages/SessionsPage.tsx"))
const SessionPage = lazy(() => import("./pages/SessionPage.tsx"))

/** One page for both tabs of a session: switching keeps the conversation as it was. */
const frame = "/sessions/:id"

/**
 * The sessions list and a session; its changes are its page's Changes tab, which
 * `/sessions/:id/changes` opens.
 */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/sessions", page: SessionsPage, title: SessionsWebMessages.text("title") },
  {
    pattern: "/sessions/:id",
    page: SessionPage,
    title: SessionsWebMessages.text("title"),
    layout: "fill",
    frame,
  },
  {
    pattern: "/sessions/:id/changes",
    page: SessionPage,
    title: SessionsWebMessages.text("changesTitle"),
    layout: "fill",
    frame,
  },
]
