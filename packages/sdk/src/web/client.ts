import { Cause, Effect, Exit, Layer, Predicate, Schedule, Schema, Stream } from "effect"
import { AtomRpc } from "effect/reactivity"
import { type Rpc, RpcClient, RpcClientError, type RpcGroup, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { useCallback } from "react"
import {
  CORE_RPC_PATH,
  CoreRpcs,
  pluginRpcPath,
  SecretsRpcs,
  SessionRpcs,
  SettingsRpcs,
  WorkspaceRpcs,
} from "../contracts/index.ts"
import { literal, Text } from "../i18n/index.ts"
import { useText } from "../i18n/react.tsx"
import { accessProtocols } from "./access.ts"

/**
 * Whether `error` is the WebSocket to the server dropping, e.g. as Daive restarts. The client
 * connects again by itself, but every call in flight then fails, and so does every call sent
 * before the connection is back.
 */
export const isConnectionLost = (error: unknown): boolean =>
  error instanceof RpcClientError.RpcClientError && error.reason._tag !== "RpcClientDefect"

/** As long as the connection is lost: after 0.5 s, then less and less often, up to every 5 s. */
const untilReconnected = Schedule.min([Schedule.exponential(500, 1.5), Schedule.spaced(5000)]).pipe(
  Schedule.while(({ input }) => isConnectionLost(input)),
)

/**
 * `client`, whose `List…` calls are sent again once the connection is back: they only read, so
 * sending one twice is harmless. Other calls fail, as they may have run on the server. Name an
 * RPC `List…` only if it just reads.
 */
export const retryReads = <Rpcs extends Rpc.Any>(
  client: RpcClient.RpcClient.Flat<Rpcs, RpcClientError.RpcClientError>,
) =>
  ((tag, payload, options) => {
    const call: unknown = client(tag, payload, options)
    return tag.startsWith("List") && Effect.isEffect(call)
      ? Effect.retry(call, untilReconnected)
      : call
  }) as typeof client

/**
 * `stream`, subscribed again once the connection is back. Wrap what folds its events too: the
 * server replays them on every subscription.
 */
export const reconnecting = <A, E, R>(stream: Stream.Stream<A, E, R>) =>
  Stream.retry(stream, untilReconnected)

/**
 * Opens each WebSocket with the token the page holds at that moment: once the link of a new run was
 * opened in this tab, the client that connects again is let in, with no reload.
 *
 * @internal
 */
export const layerAccessWebSocket = Layer.succeed(Socket.WebSocketConstructor)(
  (url) => new globalThis.WebSocket(url, accessProtocols()),
)

/**
 * The WebSocket at `path` on the page's own origin, in JSON, as the server serves it
 * (`RpcServer.layerHttp` with `protocol: "websocket"` and `RpcSerialization.layerJson`), offering
 * the run's access token (`accessProtocols`) each time it connects. In development, Vite proxies
 * it.
 */
const socketProtocol = (path: string) =>
  RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
    Layer.provide(
      Layer.unwrap(
        Effect.sync(() =>
          Socket.layerWebSocket(
            `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}${path}`,
          ),
        ),
      ),
    ),
    Layer.provide([layerAccessWebSocket, RpcSerialization.layerJson]),
  )

/**
 * What the web calls on the core's WebSocket: `CoreRpcs` with the groups of sessions, workspaces
 * and settings. Merging a group `CoreRpcs` already holds changes nothing.
 */
const DaiveClientRpcs = CoreRpcs.merge(SessionRpcs, WorkspaceRpcs, SettingsRpcs, SecretsRpcs)

/**
 * The typed client of the core's RPCs, as atoms for React: `DaiveClient.query("ListAppInfo",
 * undefined)`. One connection, shared by the app and its plugins.
 */
export class DaiveClient extends AtomRpc.Service<DaiveClient>()("@daive/sdk/web/DaiveClient", {
  group: DaiveClientRpcs,
  protocol: socketProtocol(CORE_RPC_PATH),
  makeEffect: RpcClient.make(DaiveClientRpcs, { flatten: true }).pipe(Effect.map(retryReads)),
}) {}

/**
 * What `pluginClient` gives: the client of the RPCs `Rpcs`, as atoms for React and as a service.
 * It has a name so that a module exporting one can be written in a declaration file: left to
 * inference, the type spells out effect's internals, which no declaration may name. A module
 * whose group is large says it (`PluginClient<RpcGroup.Rpcs<typeof TodoRpcs>>`).
 */
export interface PluginClient<Rpcs extends Rpc.Any>
  extends AtomRpc.AtomRpcClient<PluginClient<Rpcs>, string, Rpcs> {}

/** The RPCs of a plugin's handle, `never` when it has none. */
export type RpcsOfPlugin<H> = H extends {
  readonly rpcs: RpcGroup.RpcGroup<infer R>
}
  ? R
  : never

/**
 * The typed client of the RPCs of the plugin `plugin` (its handle, `definePlugin`), on that
 * plugin's own WebSocket (`pluginRpcPath`), opened the first time one of its atoms is read. Call
 * it once, at the top of a module.
 */
export const pluginClient = <H extends { readonly id: string; readonly rpcs: RpcGroup.Any }>(
  plugin: H,
): PluginClient<RpcsOfPlugin<H>> =>
  AtomRpc.Service<PluginClient<RpcsOfPlugin<H>>>()(`@daive/sdk/web/PluginClient/${plugin.id}`, {
    group: plugin.rpcs as RpcGroup.RpcGroup<RpcsOfPlugin<H>>,
    protocol: socketProtocol(pluginRpcPath(plugin.id)),
    makeEffect: RpcClient.make(plugin.rpcs as RpcGroup.RpcGroup<RpcsOfPlugin<H>>, {
      flatten: true,
    }).pipe(Effect.map(retryReads)),
  })

const isText = Schema.is(Text)

/**
 * Why the call that ended with `exit` failed, as a sentence for the person; `null` when it did not.
 * A `Refused` (or any error) whose `message` is a `Text` gives it; a defect gives its message as a
 * literal. Render it with `TextView` or `useText()` (`@daive/sdk/i18n/react`).
 */
export const failureTextOf = (exit: Exit.Exit<unknown, unknown>): Text | null =>
  Exit.isSuccess(exit) ? null : causeTextOf(exit.cause)

/** Why something failed with `cause`, as a sentence for the person (see `failureTextOf`). */
export const causeTextOf = (cause: Cause.Cause<unknown>): Text => {
  const error = Cause.squash(cause)
  if (!Predicate.hasProperty(error, "message")) return literal(String(error))
  const message: unknown = error.message
  if (typeof message === "string") return literal(message)
  return isText(message) ? message : literal(String(error))
}

/**
 * `failureTextOf`, rendered: `const failure = useFailureText(); setError(failure(exit))`. Prefer
 * keeping the `Text` and rendering it with `TextView`, which follows a change of catalogs.
 */
export const useFailureText = (): ((exit: Exit.Exit<unknown, unknown>) => string | null) => {
  const text = useText()
  return useCallback(
    (exit: Exit.Exit<unknown, unknown>) => {
      const failure = failureTextOf(exit)
      return failure === null ? null : text(failure)
    },
    [text],
  )
}
