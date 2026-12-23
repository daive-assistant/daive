import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { EventsWebMessages } from "./messages.ts"

const EventsPage = lazy(() => import("./pages/EventsPage.tsx"))
const EventDraftPage = lazy(() => import("./pages/EventDraftPage.tsx"))
const EventEditPage = lazy(() => import("./pages/EventEditPage.tsx"))
const GivenEventPage = lazy(() => import("./pages/GivenEventPage.tsx"))

/** One page: the draft gets its own address with my first change, the caret staying where it is. */
const DRAFT_FRAME = "/events/draft"

/** Tooling › Events, and the pages of one event: full width, with room for Claude beside it. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/events",
    page: EventsPage,
    title: EventsWebMessages.text("title"),
  },
  {
    pattern: "/events/new",
    page: EventDraftPage,
    title: EventsWebMessages.text("editor.newTitle"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/events/drafts/:id",
    page: EventDraftPage,
    title: EventsWebMessages.text("editor.newTitle"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/events/mine/:name",
    page: EventEditPage,
    title: EventsWebMessages.text("title"),
    layout: "fill",
  },
  {
    pattern: "/events/from/:name",
    page: GivenEventPage,
    title: EventsWebMessages.text("title"),
    layout: "fill",
  },
]
