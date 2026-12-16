import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { CatalogRegistry } from "../src/i18n/index.ts"
import { I18nProvider } from "../src/i18n/react.tsx"
import { componentsCatalogs } from "../src/ui/catalogs.ts"
import { Gallery } from "./Gallery.tsx"
import "./gallery.css"
import { GalleryMessages } from "./messages.ts"

const root = document.getElementById("root")
if (root === null) throw new Error("#root is missing from index.html")

const registry = new CatalogRegistry()
for (const catalog of [...componentsCatalogs, GalleryMessages]) registry.register(catalog)

createRoot(root).render(
  <StrictMode>
    <I18nProvider language="en" registry={registry}>
      <Gallery />
    </I18nProvider>
  </StrictMode>,
)
