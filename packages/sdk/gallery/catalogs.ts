import { RunMessages, SchemaMessages, ValueMessages, WorkMessages } from "../src/contracts/index.ts"
import type { AnyCatalog } from "../src/i18n/index.ts"
import { componentsCatalogs } from "../src/ui/catalogs.ts"
import { sdkWebCatalogs } from "../src/web/messages.ts"
import { GalleryMessages } from "./messages.ts"

/**
 * What the gallery says: the components', its own, and those of the shared pieces of
 * `@daive/sdk/web` (their words, a run's and the states of work).
 */
export const galleryCatalogs: ReadonlyArray<AnyCatalog> = [
  ...componentsCatalogs,
  GalleryMessages,
  ...sdkWebCatalogs,
  RunMessages,
  SchemaMessages,
  ValueMessages,
  WorkMessages,
]
