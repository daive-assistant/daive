import type { AnyCatalog } from "../i18n/index.ts"
import { ComponentsMessages } from "./messages.ts"
import { IconMessages, IconWordsMessages } from "./primitives/iconMessages.ts"

/** The catalogs of this package, for the app's `CatalogRegistry` to register. */
export const componentsCatalogs: ReadonlyArray<AnyCatalog> = [
  ComponentsMessages,
  IconMessages,
  IconWordsMessages,
]
