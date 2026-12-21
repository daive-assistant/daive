import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { Text } from "../values/Text.ts"
import { ClashBlockText, RadarState } from "./Collision.ts"

/** What `TellCollision` did: the sessions told, and those that could not be, with why. */
export const TellResult = Schema.Struct({
  told: Schema.Array(Schema.String),
  failed: Schema.Array(Schema.Struct({ session: Schema.String, reason: Text })),
})
export type TellResult = typeof TellResult.Type

/** The blocks' texts of a collision, and the `seen` they were read under. */
export const CollisionBlocks = Schema.Struct({
  seen: Schema.String,
  blocks: Schema.Array(ClashBlockText),
})
export type CollisionBlocks = typeof CollisionBlocks.Type

/**
 * The collision radar of the core: what it sees, at once and on every change; the text of a
 * collision's blocks; and Tell both. It reads git in Daive's own store and writes nothing in a
 * repository.
 */
export class RadarRpcs extends RpcGroup.make(
  Rpc.make("WatchRadar", { success: RadarState, stream: true }),
  /** The blocks' text, as the last check read it: no git runs. */
  Rpc.make("ListCollisionBlocks", {
    payload: { id: Schema.String },
    success: CollisionBlocks,
    error: Refused,
  }),
  /**
   * Tells each side's lead session who keeps the lines (`keeps`): the other one first. Refused
   * when `seen` is no longer the collision's.
   */
  Rpc.make("TellCollision", {
    payload: { id: Schema.String, keeps: Schema.Literals(["a", "b"]), seen: Schema.String },
    success: TellResult,
    error: Refused,
  }),
) {}
