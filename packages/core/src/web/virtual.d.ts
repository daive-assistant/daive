/**
 * The plugins of the project this interface is built for, as the build writes them
 * (`pluginsModuleOf` in `../vite/pluginsModule.ts`): by id, each plugin's web side and catalogs,
 * loaded only when asked, so that the browser fetches those of the plugins that run and no other.
 * A plugin with neither is not in it. `devtools` is the sandbox's Devtools when the build was
 * given them (`WebOptions.devtools`, `devtoolsExportOf`), `null` in every other interface.
 */
declare module "virtual:daive/plugins" {
  import type { DevtoolsHost } from "@daive/sdk/contracts"
  import type { AnyCatalog } from "@daive/sdk/i18n"
  import type { WebPlugin } from "@daive/sdk/web"
  import type { ComponentType } from "react"

  export interface PluginParts {
    /** Its web entry, whose default export is its `defineWebPlugin(…)`. */
    readonly web?: () => Promise<{ readonly default?: WebPlugin }>
    /** Its catalogs, the default export of its `messages` entry. */
    readonly messages?: () => Promise<{ readonly default?: ReadonlyArray<AnyCatalog> }>
  }

  export const plugins: ReadonlyMap<string, PluginParts>
  export const devtools: null | (() => Promise<{ readonly default: ComponentType<DevtoolsHost> }>)
}
