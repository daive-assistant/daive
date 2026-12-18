import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Text } from "../values/Text.ts"
import { PluginManifest } from "./Manifest.ts"

/**
 * - `active`: loaded, its contributions are in place.
 * - `failed`: listed by the project, but it could not be loaded, see `error`.
 */
export const PluginState = Schema.Literals(["active", "failed"])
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

/** A plugin the project lists, and what this Daive does with it: listed is active. */
export class Plugin extends Schema.Class<Plugin>("Plugin")({
  manifest: PluginManifest,
  state: PluginState,
  /** Why it could not be loaded, `null` when it could. */
  error: Schema.NullOr(Text),
  /** Whether it has a server side, a web side. */
  server: Schema.Boolean,
  web: Schema.Boolean,
}) {}

/** Under the core's own path, so that one prefix is all a proxy has to forward. */
export const PLUGIN_RPC_PREFIX = "/rpc/plugins"

/** The path of the WebSocket the RPCs of the plugin `id` are served at. */
export const pluginRpcPath = (id: string) => `${PLUGIN_RPC_PREFIX}/${id}`

/** The plugins of the project. */
export class PluginRpcs extends RpcGroup.make(
  /** Every plugin the project lists, by name, at once and then on every change. */
  Rpc.make("WatchPlugins", { success: Schema.Array(Plugin), stream: true }),
) {}
