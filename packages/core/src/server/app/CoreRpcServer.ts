import { CORE_RPC_PATH, CoreRpcs } from "@daive/sdk/contracts"
import { Layer } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { AttentionHandlers } from "../attention/index.ts"
import { CatalogHandlers } from "../catalog/index.ts"
import { ClockHandlers } from "../clock/index.ts"
import { CustomEventHandlers } from "../customEvents/index.ts"
import { DaveHandlers } from "../dave/index.ts"
import { EventHandlers } from "../events/index.ts"
import { NotificationHandlers } from "../notifications/index.ts"
import { PermissionHandlers } from "../permissions/index.ts"
import { PlatformHandlers } from "../platform/index.ts"
import { PluginHandlers } from "../plugins/index.ts"
import { RadarHandlers } from "../radar/index.ts"
import { ReviewHandlers } from "../reviews/index.ts"
import { QueueHandlers, RunHandlers } from "../runs/index.ts"
import { SchemaHandlers } from "../schemas/index.ts"
import { SecretsHandlers } from "../secrets/index.ts"
import { SessionHandlers } from "../sessions/index.ts"
import { ClaudeSettingsHandlers, SettingsHandlers } from "../settings/index.ts"
import { SpaceHandlers } from "../spaces/index.ts"
import { StoreHandlers } from "../store/index.ts"
import { TriggerHandlers } from "../triggers/index.ts"
import { VariableHandlers } from "../variables/index.ts"
import { WorkHandlers } from "../work/index.ts"
import { WorkspaceHandlers } from "../workspaces/index.ts"

/** The handlers of the core groups, each from its context: they only hand over to a service. */
export const CoreHandlers = Layer.mergeAll(
  PlatformHandlers,
  PluginHandlers,
  SessionHandlers,
  WorkspaceHandlers,
  SettingsHandlers,
  ClaudeSettingsHandlers,
  SecretsHandlers,
  StoreHandlers,
  EventHandlers,
  CustomEventHandlers,
  NotificationHandlers,
  CatalogHandlers,
  RunHandlers,
  QueueHandlers,
  TriggerHandlers,
  ClockHandlers,
  AttentionHandlers,
  WorkHandlers,
  ReviewHandlers,
  RadarHandlers,
  SchemaHandlers,
  VariableHandlers,
  SpaceHandlers,
  DaveHandlers,
  PermissionHandlers,
)

/** Every core RPC (`CoreRpcs`), on one WebSocket at `/rpc`, in JSON. */
export const CoreRpcServer = RpcServer.layerHttp({
  group: CoreRpcs,
  path: CORE_RPC_PATH,
  protocol: "websocket",
}).pipe(Layer.provide([CoreHandlers, RpcSerialization.layerJson]))
