import type { PluginManifest } from "@daive/sdk/contracts"
import type { PluginEnv, Plugins } from "@daive/sdk/server"
import { Context, type Effect, type Scope } from "effect"
import type { PluginEntries } from "../../../project/index.ts"

/** A plugin the host runs: its manifest and where its files are. */
export interface PluginIdentity {
  readonly manifest: PluginManifest
  readonly directory: string
  /** The file of each part it has, as its source gives them. */
  readonly entries: PluginEntries
}

/**
 * What the core gives a plugin it loads. Its adapter lives in `app/`, which sees every context,
 * so that the plugins context depends on the platform alone. What it gives is bound to the
 * plugin's id and lasts until `scope` closes, with the app.
 */
export class PluginEnvFactory extends Context.Service<
  PluginEnvFactory,
  {
    /**
     * The services the plugin's layer is given, each bound to its id: all but `Plugins`, which
     * the host that loads the plugins adds, since the plugins' states are its own to give.
     */
    readonly make: (
      plugin: PluginIdentity,
      scope: Scope.Scope,
    ) => Effect.Effect<Context.Context<Exclude<PluginEnv, Plugins>>>
  }
>()("@daive/core/server/plugins/PluginEnvFactory") {}
