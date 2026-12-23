import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { SpacesWebMessages } from "./messages.ts"

const SpacesPage = lazy(() => import("./pages/SpacesPage.tsx"))
const SpacePage = lazy(() => import("./pages/SpacePage.tsx"))

/** The Focus mode: every space, then one. */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/focus", page: SpacesPage, title: SpacesWebMessages.text("title") },
  {
    pattern: "/focus/:space",
    page: SpacePage,
    title: SpacesWebMessages.text("spaceTitle"),
    layout: "fill",
  },
]
