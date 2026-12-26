/**
 * What a plugin's server side is written against: the services the core gives it, and the shape
 * of what it gives back. The core implements every service here; a plugin only reads them. Each
 * service is bound to the plugin's id by the core, so that a plugin never passes its own id.
 */
import { Context, type FileSystem, type Layer, type Path } from "effect"
import type { HttpClient } from "effect/http"
import type { ChildProcessSpawner } from "effect/process"
import type { Rpc, RpcGroup } from "effect/rpc"
import type { Socket } from "effect/socket"
import type {
  AppMode,
  EventDeclaration,
  NoticeKind,
  PluginManifest,
  SettingsField,
} from "../contracts/index.ts"
import type { AnyPluginHandle, StoreSpec } from "../plugin/index.ts"
import type { Catalog } from "./Catalog.ts"
import type { ChildEnv } from "./ChildEnv.ts"
import type { Crafts } from "./Crafts.ts"
import type { Events } from "./Events.ts"
import type { PluginFiles } from "./Files.ts"
import type { Journal } from "./Journal.ts"
import type { LoopbackGate } from "./LoopbackGate.ts"
import type { Notifications } from "./Notifications.ts"
import type { Permissions } from "./Permissions.ts"
import type { PluginSettings } from "./PluginSettings.ts"
import type { Plugins } from "./Plugins.ts"
import type { Redactor } from "./Redactor.ts"
import type { Rules } from "./Rules.ts"
import type { Runs } from "./Runs.ts"
import type { ServedProcess } from "./ServedProcess.ts"
import type { SessionEdits } from "./SessionEdits.ts"
import type { SessionSkills } from "./SessionSkills.ts"
import type { Sessions } from "./Sessions.ts"
import type { SessionTexts } from "./SessionTexts.ts"
import type { SessionRules, SessionTools } from "./SessionTools.ts"
import type { Store } from "./Store.ts"
import type { Triggers } from "./Triggers.ts"
import type { Workspaces } from "./Workspaces.ts"

export * from "./Author.ts"
export * from "./AuthoredFiles.ts"
export * from "./Catalog.ts"
export * from "./Channel.ts"
export * from "./ChildEnv.ts"
export * from "./Crafts.ts"
export * from "./Drafts.ts"
export * from "./Events.ts"
export * from "./Files.ts"
export * from "./filterCraft.ts"
export * from "./followTurns.ts"
export * from "./inert.ts"
export * from "./Journal.ts"
export * from "./LoopbackGate.ts"
export * from "./NamedFilters.ts"
export * from "./NamedSchemas.ts"
export * from "./Notifications.ts"
export * from "./OperationFailed.ts"
export * from "./Permissions.ts"
export * from "./PluginSettings.ts"
export * from "./Plugins.ts"
export * from "./Redactor.ts"
export * from "./Remote.ts"
export * from "./RemoteClient.ts"
export * from "./Rules.ts"
export * from "./RunStores.ts"
export * from "./Runs.ts"
export * from "./ServedProcess.ts"
export * from "./SessionEdits.ts"
export * from "./SessionSkills.ts"
export * from "./Sessions.ts"
export * from "./SessionTexts.ts"
export * from "./SessionTools.ts"
export * from "./Store.ts"
export * from "./Triggers.ts"
export * from "./Workspaces.ts"

/** What a plugin knows of itself once loaded. */
export class PluginContext extends Context.Service<
  PluginContext,
  {
    readonly manifest: PluginManifest
    /** The folder its files are in. */
    readonly directory: string
    /**
     * A folder of its own in the project's state, kept across versions, for what it stores as
     * files: its versioned JSON files through `PluginFiles`, anything else with `writeAtomically`.
     */
    readonly dataDirectory: string
    /**
     * A folder of its own for what the person writes with it and keeps with the project (an
     * agent, a rule): `<project>/<id>/`, in git with the project; under the home of a sandbox or
     * a test, never in a project. Not created for it: it makes the folder when it first writes
     * there, so a plugin that writes nothing leaves none. An id that is a folder a project keeps
     * for itself (`src`, `plugins`, `fixtures`, `node_modules`) is refused at load.
     */
    readonly authoredDirectory: string
    /**
     * The folder where Claude Code keeps its own files (its skills, its plugins) for the sessions
     * Daive opens, `null` when their environment names none: the person's in the real app, one
     * under their own temporary home in a sandbox and in tests, never the person's there. It may
     * not exist, and what it holds is Claude Code's or the person's: a plugin writes there only
     * what the person asks it to.
     */
    readonly claudeDirectory: string | null
    readonly mode: AppMode
  }
>()("@daive/sdk/server/PluginContext") {}

/**
 * What the core gives every plugin's layer, each bound to the plugin's id. `HttpClient` is the
 * one way out to a remote service (see `Remote.ts`): its requests carry no trace header.
 * `WebSocketConstructor` is what `Socket.makeWebSocket` of `effect/socket` opens the connection of a
 * channel with (`Store.channel`): to a `wss:` address, or in a sandbox and in tests to a `ws:` one
 * of `127.0.0.1`. Such an address may carry a ticket: it goes in no log and no error.
 * `ChildProcessSpawner` starts a process, always with an environment built by `ChildEnv` and
 * `extendEnv: false`: a child never sees the server's environment wholesale, nor a secret.
 * `LoopbackGate` is the one way a local service of a plugin is reached on a port; `ServedProcess`
 * runs a long process of its own, supervised (stopped with its group, idle or with Daive).
 * `SessionEdits` reads the code Claude writes, and `SessionTexts` what was said, each for a plugin
 * whose manifest declares it. `SessionSkills` gives the sessions the plugin's skills. `Crafts` gives
 * Dave what the person writes with the plugin. `Permissions` gives Settings › Permissions what of it
 * acts without asking.
 */
export type PluginEnv =
  | PluginContext
  | PluginFiles
  | Plugins
  | Sessions
  | SessionEdits
  | SessionTexts
  | SessionSkills
  | SessionTools
  | SessionRules
  | Workspaces
  | PluginSettings
  | Redactor
  | Store
  | Events
  | Journal
  | Notifications
  | Catalog
  | Runs
  | Triggers
  | Rules
  | Crafts
  | Permissions
  | HttpClient.HttpClient
  | Socket.WebSocketConstructor
  | ChildEnv
  | ChildProcessSpawner.ChildProcessSpawner
  | LoopbackGate
  | ServedProcess
  | FileSystem.FileSystem
  | Path.Path

/** What a server side exports by default, as the core reads it. */
export interface ServerPlugin {
  /** The id of its handle: the core refuses to load it when its manifest says another. */
  readonly id: string
  // biome-ignore lint/suspicious/noExplicitAny: the core serves groups of any RPCs
  readonly rpcs?: RpcGroup.RpcGroup<any> | undefined
  // biome-ignore lint/suspicious/noExplicitAny: checked by `defineServerPlugin`
  readonly layer: Layer.Layer<any, any, any>
  /** Its tab under Settings › Plugins: data, not code, the tab is generated from it. */
  readonly settings?: ReadonlyArray<SettingsField> | undefined
  /** The kinds of notification it sends, listed in Settings › Notifications. */
  readonly notices?: ReadonlyArray<NoticeKind> | undefined
  /** The kinds of event it records, by their local names. */
  readonly events?: ReadonlyArray<EventDeclaration> | undefined
  /** Its store: the kinds of rows it keeps and the data sources that read them. */
  readonly store?: StoreSpec | undefined
  /** The names of the tools its handle declares: none a tool the person makes may take. */
  readonly tools?: ReadonlyArray<string> | undefined
}

/** The RPCs of the handle `H`, `never` when it has none. */
type HandledRpcs<H extends AnyPluginHandle> =
  H["rpcs"] extends RpcGroup.RpcGroup<infer R> ? R : never

/**
 * The server side of the plugin `plugin` (its handle, `definePlugin`), the default export of its
 * server entry.
 *
 * - The handle's `rpcs`: the RPCs its web side calls, served on a WebSocket of its own
 *   (`pluginRpcPath`). Its `settings`: its tab under Settings › Plugins, static data; a project
 *   may fix some of the values in its `daive.config.ts`. "Test connection" is code: the layer
 *   calls `PluginSettings.registerCheck(check)`.
 * - `layer`: built once when the plugin is loaded, in a scope that closes when the server stops.
 *   It must give the handlers of the handle's `rpcs` (`rpcs.toLayer(...)`); what else it gives,
 *   the plugins that depend on this one find in their own layer. It may need `PluginEnv` and what
 *   the plugins it depends on give (`Deps`).
 * - The handle's `events` and `notices` (`Events.dispatch`, `Journal.append`,
 *   `Notifications.notify`) and its `store` (`defineStore`): what it records, tells and keeps of
 *   an outside service, as data. The reading is code: the layer gives each source its reader
 *   (`Store.source`).
 *
 * What is declared is data, checked when the plugin is loaded: a declaration that is not one fails
 * the load, with why; so does a handle whose id is not its manifest's.
 */
export const defineServerPlugin = <
  H extends AnyPluginHandle,
  Provides = never,
  E = never,
  Deps = never,
>(
  plugin: H,
  side: {
    readonly layer: Layer.Layer<Rpc.ToHandler<HandledRpcs<H>> | Provides, E, PluginEnv | Deps>
  },
): ServerPlugin => ({
  id: plugin.id,
  rpcs: plugin.rpcs as ServerPlugin["rpcs"],
  layer: side.layer,
  settings: plugin.declared.settings,
  notices: plugin.declared.notices,
  events: plugin.declared.events,
  ...(plugin.declared.store === undefined ? {} : { store: plugin.declared.store }),
  tools: Object.keys(plugin.tools),
})
