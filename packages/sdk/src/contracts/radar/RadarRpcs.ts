import { Rpc, RpcGroup } from "effect/rpc"
import { RadarState } from "./Collision.ts"

/**
 * The collision radar of the core: what it sees, at once and on every change. It reads git in
 * Daive's own store and writes nothing in a repository.
 */
export class RadarRpcs extends RpcGroup.make(
  Rpc.make("WatchRadar", { success: RadarState, stream: true }),
) {}
