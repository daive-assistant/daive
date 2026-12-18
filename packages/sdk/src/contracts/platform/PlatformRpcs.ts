import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** How the server runs: the real Daive, the sandbox, or a test. */
export const AppMode = Schema.Literals(["production", "sandbox", "test"])
export type AppMode = typeof AppMode.Type

/** What the server says of itself. */
export const AppInfoView = Schema.Struct({
  mode: AppMode,
  version: Schema.String,
  /** The project it runs: its name, as its `daive.config.ts` says, and its folder. */
  project: Schema.Struct({ name: Schema.String, root: Schema.String }),
  /** The folder of its state. */
  home: Schema.String,
  /** The port it listens on, `null` when it is chosen later (a test). */
  port: Schema.NullOr(Schema.Number),
  /** When this server started, epoch milliseconds. */
  startedAt: Schema.Number,
  /** Whether a `daive` command watches its sources (`dev`, `sandbox --watch`): it can restart it. */
  watched: Schema.optionalKey(Schema.Boolean),
})
export type AppInfoView = typeof AppInfoView.Type

export const Heartbeat = Schema.Struct({ at: Schema.Number })
export type Heartbeat = typeof Heartbeat.Type

/** What the server is and that it is still there. */
export class PlatformRpcs extends RpcGroup.make(
  Rpc.make("ListAppInfo", { success: AppInfoView }),
  /** `{ at }` every 3 s: the web's connection banner. */
  Rpc.make("WatchHeartbeat", { success: Heartbeat, stream: true }),
) {}

/** The path the core's RPCs are served at, on one WebSocket. */
export const CORE_RPC_PATH = "/rpc"
