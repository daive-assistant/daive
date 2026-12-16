import type { Sessions } from "@daive/sdk/server"
import { Layer } from "effect"
import type { HttpRouter } from "effect/http"
import type { PluginSource } from "../../project/index.ts"
import {
  Confinement,
  type Home,
  type HomeFileTooNew,
  LocalOnly,
  Redactor,
} from "../platform/index.ts"
import { type Plugins, PluginsLive } from "../plugins/index.ts"
import {
  type PathCompletions,
  type Quota,
  type SessionCommands,
  SessionsLive,
  SilentNotices,
  type ToolRegistry,
} from "../sessions/index.ts"
import {
  type ClaudeSettings,
  ClaudeSettingsRedaction,
  type PluginSettingsStore,
  type PluginSettingsTabs,
  type Preferences,
  type Secrets,
  SecretsRedaction,
  type SettingsChecks,
  SettingsLive,
} from "../settings/index.ts"
import {
  type BusyCheckouts,
  type FolderBrowser,
  type GitReads,
  type Workspaces,
  WorkspacesLive,
  type Worktrees,
} from "../workspaces/index.ts"
import { BusyCheckoutsHolder, BusyCheckoutsLive, FillBusyCheckouts } from "./BusyCheckouts.ts"
import { CoreRpcServer } from "./CoreRpcServer.ts"
import { PluginEnvLive } from "./PluginEnvLive.ts"
import { PluginRpcRoute } from "./PluginRpcRoute.ts"
import type { CorePorts, PlatformServices } from "./ports.ts"

/** Every core service a composition root gets, beside the HTTP routes. */
export type CoreServices =
  | CorePorts
  | Home
  | Redactor
  | Confinement
  | Plugins
  | Sessions
  | ToolRegistry
  | Quota
  | PathCompletions
  | SessionCommands
  | Preferences
  | PluginSettingsStore
  | PluginSettingsTabs
  | Secrets
  | SettingsChecks
  | ClaudeSettings
  | Workspaces
  | GitReads
  | Worktrees
  | FolderBrowser
  | BusyCheckouts

export interface MakeAppOptions<E1, E2> {
  readonly home: Layer.Layer<Home, E1, PlatformServices>
  readonly adapters: Layer.Layer<CorePorts, E2, Home | PlatformServices>
  /** The plugins of the project, in the order it lists them: each is loaded when the app starts. */
  readonly plugins: ReadonlyArray<PluginSource>
  /**
   * The port Vite serves the interface on when this server does not serve it itself: its pages
   * may call this server (`LocalOnly`). `null` or missing otherwise.
   */
  readonly webPort?: number | null
  /**
   * Routes only this composition root serves (the sandbox's), given every core service and the
   * platform's.
   */
  readonly extraRoutes?: Layer.Layer<
    never,
    never,
    HttpRouter.HttpRouter | CoreServices | PlatformServices
  >
}

/**
 * Every core service and every HTTP route but the web interface: the one wiring, used by
 * `main.ts`, the sandbox and the tests. Each context comes from its `index.ts`, built after those
 * it depends on: the redactor, the vault's secrets that feed it, the settings, the workspaces, the
 * sessions, then the plugins last, when every facet exists. The core's RPCs at `/rpc`, each
 * plugin's at `pluginRpcPath(id)`, every route behind `LocalOnly`.
 *
 * The sessions tell nobody of what happens to them (`SilentNotices`): notifications arrive in
 * milestone 2.
 */
export const makeApp = <E1, E2>(
  options: MakeAppOptions<E1, E2>,
): Layer.Layer<
  CoreServices,
  E1 | E2 | HomeFileTooNew,
  HttpRouter.HttpRouter | PlatformServices
> => {
  const busy = new BusyCheckoutsHolder()
  const Services = PluginsLive(options.plugins).pipe(
    Layer.provideMerge(PluginEnvLive),
    Layer.provideMerge(
      FillBusyCheckouts(busy).pipe(
        Layer.provideMerge(SessionsLive),
        Layer.provideMerge(SilentNotices.layer),
      ),
    ),
    Layer.provideMerge(WorkspacesLive.pipe(Layer.provideMerge(BusyCheckoutsLive(busy)))),
    // The redactor knows every secret before anything is served.
    Layer.provideMerge(Layer.merge(SecretsRedaction, ClaudeSettingsRedaction)),
    Layer.provideMerge(SettingsLive),
    Layer.provideMerge(Layer.merge(Redactor.layer, Confinement.layer)),
    Layer.provideMerge(options.adapters),
    Layer.provideMerge(options.home),
  )
  const Routes = Layer.mergeAll(
    CoreRpcServer,
    PluginRpcRoute,
    LocalOnly(options.webPort ?? null),
    options.extraRoutes ?? Layer.empty,
  )
  return Routes.pipe(Layer.provideMerge(Services))
}
