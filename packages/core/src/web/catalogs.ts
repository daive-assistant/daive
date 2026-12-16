import { coreCatalogs } from "@daive/sdk/contracts"
import { type AnyCatalog, CatalogRegistry } from "@daive/sdk/i18n"
import { componentsCatalogs } from "@daive/sdk/ui"
import { sdkWebCatalogs } from "@daive/sdk/web"
import { ShellMessages } from "./messages.ts"

/**
 * The web's own catalogs: the shell's, then each feature's (its `messages.ts`); this list gains
 * one line per feature.
 */
export const shellCatalogs: ReadonlyArray<AnyCatalog> = [ShellMessages]

/**
 * The one registry of the interface: the core's catalogs (what the server sends), the UI's, the
 * SDK's web pieces', the shell's and the features'. Each plugin's are registered as it loads
 * (`PluginsProvider`).
 */
export const registry = new CatalogRegistry()

for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  ...shellCatalogs,
]) {
  registry.register(catalog)
}
