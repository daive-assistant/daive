import { coreCatalogs } from "@daive/sdk/contracts"
import { type AnyCatalog, CatalogRegistry } from "@daive/sdk/i18n"
import { componentsCatalogs } from "@daive/sdk/ui"
import { ShellMessages } from "./messages.ts"

/** The shell's own catalogs. */
export const shellCatalogs: ReadonlyArray<AnyCatalog> = [ShellMessages]

/**
 * The one registry of the interface: the core's catalogs (what the server sends), the UI's and
 * the shell's. Each plugin's are registered as it loads (`PluginsProvider`).
 */
export const registry = new CatalogRegistry()

for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...shellCatalogs]) {
  registry.register(catalog)
}
