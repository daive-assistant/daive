import type { Refused } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * Imports a plugin's entry, by the file its source gives for it (`PluginSource.entries`). The real
 * one is `DynamicImportLoader`.
 */
export class PluginLoader extends Context.Service<
  PluginLoader,
  {
    /** Imports the module `file`, an absolute path, and gives its default export, whatever it is. */
    readonly load: (file: string) => Effect.Effect<unknown, Refused>
    /**
     * Makes the next `load` of a file of `directory` evaluate it and its folder's modules again
     * (a plugin reloaded). `null`: this loader cannot, and a changed plugin needs a restart.
     */
    readonly renew: ((directory: string) => Effect.Effect<void>) | null
    /**
     * Whether `renew` evaluates the plugin of `directory` again whole: one of the project's own
     * plugins, outside `node_modules`. `false` for every folder when `renew` is `null`.
     */
    readonly renews: (directory: string) => boolean
  }
>()("@daive/core/server/plugins/PluginLoader") {}
