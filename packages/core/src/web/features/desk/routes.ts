import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { DeskWebMessages } from "./messages.ts"

const DeskPage = lazy(() => import("./pages/DeskPage.tsx"))

/** The desk: the home of the app, what waits for me. */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/", page: DeskPage, title: DeskWebMessages.text("title") },
]
