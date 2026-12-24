import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { Text } from "../values/Text.ts"
import { PluginManifest } from "./Manifest.ts"

/**
 * - `active`: loaded, its contributions are in place.
 * - `failed`: listed by the project, but it could not be loaded, see `error`.
 * - `off`: nothing of it runs: I turned it off (`enabled`), or one it needs is off, see `error`.
 */
export const PluginState = Schema.Literals(["active", "failed", "off"])
export type PluginState = typeof PluginState.Type

/**
 * What of a plugin ran and kept it from being swapped: a run of one of its kinds, or a call of
 * one of its tools or functions; `href` leads to it.
 */
export const ReloadBusy = Schema.Struct({
  kind: Schema.Literals(["run", "call"]),
  label: Schema.String,
  /** Epoch ms. */
  since: Schema.Number,
  href: Schema.NullOr(Schema.String),
})
export type ReloadBusy = typeof ReloadBusy.Type

/**
 * What came of a plugin's last swap for its sources as they are:
 * - `reloaded`: its new code runs.
 * - `kept`: its new code did not load, or its layer broke; its previous version still runs.
 * - `held`: something of it runs (`busy`); the swap goes by itself once that ends.
 * - `failed`: neither its new code nor its previous version loads.
 */
export const ReloadOutcome = Schema.Literals(["reloaded", "kept", "held", "failed"])
export type ReloadOutcome = typeof ReloadOutcome.Type

/** A plugin's last swap, as its row on the Plugins page tells it. Kept in memory: a restart drops it. */
export class PluginReload extends Schema.Class<PluginReload>("PluginReload")({
  /** The generation of the code that runs: 0 as started. */
  generation: Schema.Int,
  outcome: ReloadOutcome,
  /** When the swap began, epoch ms. */
  at: Schema.Number,
  /** How long it took; `null` when nothing was swapped (`held`). */
  ms: Schema.NullOr(Schema.Number),
  /** The files that changed, from its folder: the last 5. */
  files: Schema.Array(Schema.String),
  /** Why its new code did not load: one line of the plugin's own words, shown as a literal. */
  error: Schema.NullOr(Schema.String),
  /** What of it runs and holds the swap. */
  busy: Schema.Array(ReloadBusy),
  /** Whether its store's declaration changed: its rows are read again in full. */
  storeChanged: Schema.Boolean,
}) {}

/** A plugin the project lists, and what this Daive does with it: it runs unless I turned it off. */
export class Plugin extends Schema.Class<Plugin>("Plugin")({
  manifest: PluginManifest,
  state: PluginState,
  /** Whether I leave it on, on this machine: a new one is. On, it may still be `failed` or `off`. */
  enabled: Schema.Boolean,
  /** Why it could not be loaded, or which plugin it needs is off; `null` otherwise. */
  error: Schema.NullOr(Text),
  /** Whether it has a server side, a web side. */
  server: Schema.Boolean,
  web: Schema.Boolean,
  /** Whether a save of its server side swaps it in place: a plugin of the project, watched. */
  reloadable: Schema.optionalKey(Schema.Boolean),
  /** Its last swap since the server started; `null` or absent before the first. */
  reload: Schema.optionalKey(Schema.NullOr(PluginReload)),
}) {}

/** Under the core's own path, so that one prefix is all a proxy has to forward. */
export const PLUGIN_RPC_PREFIX = "/rpc/plugins"

/** The path of the WebSocket the RPCs of the plugin `id` are served at. */
export const pluginRpcPath = (id: string) => `${PLUGIN_RPC_PREFIX}/${id}`

/** The plugins of the project. */
export class PluginRpcs extends RpcGroup.make(
  /** Every plugin the project lists, by name, at once and then on every change. */
  Rpc.make("WatchPlugins", { success: Schema.Array(Plugin), stream: true }),
  /**
   * Swaps the plugin `id` for its sources as they are, as a save does: what came of it. Refused
   * when the server is not watched, or when the plugin cannot be swapped in place.
   */
  Rpc.make("ReloadPlugin", {
    payload: { id: Schema.String },
    success: PluginReload,
    error: Refused,
  }),
  /**
   * Turns the plugin `id` on or off, at once and until I say otherwise, on this machine. The plugins
   * that need it stop and start with it; those that use it start again without it, or with it.
   * Refused, nothing changed, while something of one of them runs.
   */
  Rpc.make("SetPluginEnabled", {
    payload: { id: Schema.String, enabled: Schema.Boolean },
    success: Schema.Void,
    error: Refused,
  }),
  /** Asks the `daive` command that watches this server to start it again. */
  Rpc.make("RestartDaive", { success: Schema.Void, error: Refused }),
) {}
