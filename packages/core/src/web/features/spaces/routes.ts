import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { SpacesWebMessages } from "./messages.ts"

const SpacesPage = lazy(() => import("./pages/SpacesPage.tsx"))
const NewSpacePage = lazy(() => import("./pages/NewSpacePage.tsx"))
const SpacePage = lazy(() => import("./pages/SpacePage.tsx"))

/** One page: the draft gets its own address with my first change, the caret staying where it is. */
const DRAFT_FRAME = "/focus/draft"

/** The Focus mode: every space, a new one, then one. */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/focus", page: SpacesPage, title: SpacesWebMessages.text("title") },
  {
    pattern: "/focus/new",
    page: NewSpacePage,
    title: SpacesWebMessages.text("newSpace"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/focus/drafts/:id",
    page: NewSpacePage,
    title: SpacesWebMessages.text("newSpace"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/focus/:space",
    page: SpacePage,
    title: SpacesWebMessages.text("spaceTitle"),
    layout: "fill",
  },
]
