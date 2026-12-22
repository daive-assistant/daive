import type { CoreRoute } from "@daive/sdk/web"
import { Shapes } from "lucide-react"
import { lazy } from "react"
import { SchemasWebMessages } from "./messages.ts"

const SchemasTab = lazy(() => import("./pages/SchemasTab.tsx"))
const SchemaDraftPage = lazy(() => import("./pages/SchemaDraftPage.tsx"))
const SchemaEditPage = lazy(() => import("./pages/SchemaEditPage.tsx"))
const ProvidedSchemaPage = lazy(() => import("./pages/ProvidedSchemaPage.tsx"))

/** One page: the draft gets its own address with my first change, the caret staying where it is. */
const DRAFT_FRAME = "/settings/schemas/draft"

/** Settings › Schemas, and the pages of one schema: full width, with room for Claude beside it. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/settings/schemas",
    page: SchemasTab,
    title: SchemasWebMessages.text("title"),
    settingsTab: { label: SchemasWebMessages.text("title"), order: 45, icon: Shapes },
  },
  {
    pattern: "/settings/schemas/new",
    page: SchemaDraftPage,
    title: SchemasWebMessages.text("editor.newTitle"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/settings/schemas/drafts/:id",
    page: SchemaDraftPage,
    title: SchemasWebMessages.text("editor.newTitle"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/settings/schemas/mine/:name",
    page: SchemaEditPage,
    title: SchemasWebMessages.text("title"),
    layout: "fill",
  },
  {
    pattern: "/settings/schemas/from/:name",
    page: ProvidedSchemaPage,
    title: SchemasWebMessages.text("title"),
    layout: "fill",
  },
]
