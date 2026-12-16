import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { NotificationsWebMessages } from "./messages.ts"

const NotificationsPage = lazy(() => import("./pages/NotificationsPage.tsx"))

/** The notifications page; the bell of the sidebar leads to it. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/notifications",
    page: NotificationsPage,
    title: NotificationsWebMessages.text("title"),
  },
]
