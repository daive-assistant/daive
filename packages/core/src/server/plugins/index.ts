/**
 * The plugins context: the plugins the project lists, and the server side of each, loaded when the
 * app starts, but those I turned off. What a plugin is given comes through the `PluginEnvFactory` port, whose adapter is
 * in `app/`: this context depends on the project's list alone.
 */
import type { PluginSource } from "../../project/index.ts"
import { Plugins } from "./application/PluginHost.ts"

export { DynamicImportLoader } from "./adapters/DynamicImportLoader.ts"
export {
  errorLineOf,
  GENERATION_PARAM,
  inheritedUrl,
  installGenerationHook,
} from "./adapters/GenerationHook.ts"
export { MemoryPluginLoader } from "./adapters/MemoryPluginLoader.ts"
export {
  LOAD_TIMEOUT,
  PLUGIN_LOG_KEY,
  Plugins,
  type RpcEndpoint,
  type Swap,
} from "./application/PluginHost.ts"
export { PLUGINS_FILE_NAME } from "./application/pluginsFile.ts"
export { loadOrder, type Needs } from "./domain/loadOrder.ts"
export {
  type PluginDeclarations,
  PluginEnvFactory,
  type PluginIdentity,
} from "./ports/PluginEnvFactory.ts"
export { PluginLoader } from "./ports/PluginLoader.ts"
export { PluginHandlers } from "./rpc/handlers.ts"

/**
 * The plugins of `sources`. Needs the `Home`, and the `PluginLoader` and `PluginEnvFactory` ports. Built last:
 * loading a plugin needs every facet.
 */
export const PluginsLive = (sources: ReadonlyArray<PluginSource>) => Plugins.layer(sources)
