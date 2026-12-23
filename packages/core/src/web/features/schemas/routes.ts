import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { SchemasWebMessages } from "./messages.ts"

const SchemasPage = lazy(() => import("./pages/SchemasPage.tsx"))
const SchemaDraftPage = lazy(() => import("./pages/SchemaDraftPage.tsx"))
const SchemaEditPage = lazy(() => import("./pages/SchemaEditPage.tsx"))
const ProvidedSchemaPage = lazy(() => import("./pages/ProvidedSchemaPage.tsx"))

/** One page: the draft gets its own address with my first change, the caret staying where it is. */
const DRAFT_FRAME = "/schemas/draft"

/** Tooling › Schemas, and the pages of one schema: full width, with room for Claude beside it. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/schemas",
    page: SchemasPage,
    title: SchemasWebMessages.text("title"),
  },
  {
    pattern: "/schemas/new",
    page: SchemaDraftPage,
    title: SchemasWebMessages.text("editor.newTitle"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/schemas/drafts/:id",
    page: SchemaDraftPage,
    title: SchemasWebMessages.text("editor.newTitle"),
    layout: "fill",
    frame: DRAFT_FRAME,
  },
  {
    pattern: "/schemas/mine/:name",
    page: SchemaEditPage,
    title: SchemasWebMessages.text("title"),
    layout: "fill",
  },
  {
    pattern: "/schemas/from/:name",
    page: ProvidedSchemaPage,
    title: SchemasWebMessages.text("title"),
    layout: "fill",
  },
]
