import {
  CORE_RPC_PATH,
  CoreRpcs,
  Refused,
  SettingsMessages,
  SettingsRpcs,
} from "@daive/sdk/contracts"
import { Effect, Layer, Stream } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { PlatformHandlers } from "../platform/index.ts"
import { PluginHandlers } from "../plugins/index.ts"
import { SessionHandlers } from "../sessions/index.ts"
import { SettingsHandlers } from "../settings/index.ts"
import { WorkspaceHandlers } from "../workspaces/index.ts"

/**
 * The RPCs of Claude Code's settings file, until the settings context serves them: nothing to
 * watch, and a write refused. Its service comes with the editor of that file.
 */
const ClaudeSettingsPending = Layer.mergeAll(
  SettingsRpcs.toLayerHandler("WatchClaudeSettings", () => Stream.never),
  SettingsRpcs.toLayerHandler("SetClaudeSettings", () =>
    Effect.fail(new Refused({ message: SettingsMessages.text("claudeSettingsWriteFailed") })),
  ),
)

/** The handlers of the core groups, each from its context: they only hand over to a service. */
export const CoreHandlers = Layer.mergeAll(
  PlatformHandlers,
  PluginHandlers,
  SessionHandlers,
  WorkspaceHandlers,
  SettingsHandlers,
  ClaudeSettingsPending,
)

/** Every core RPC (`CoreRpcs`), on one WebSocket at `/rpc`, in JSON. */
export const CoreRpcServer = RpcServer.layerHttp({
  group: CoreRpcs,
  path: CORE_RPC_PATH,
  protocol: "websocket",
}).pipe(Layer.provide([CoreHandlers, RpcSerialization.layerJson]))
