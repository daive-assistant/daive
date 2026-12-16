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
  }
>()("@daive/core/server/plugins/PluginLoader") {}
