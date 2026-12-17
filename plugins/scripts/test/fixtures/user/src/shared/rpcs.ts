import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** User's own RPCs, which the tests of Scripts call on its WebSocket. */
export class UserRpcs extends RpcGroup.make(
  /**
   * The services of Scripts this plugin's layer was given, by key, and whether it approved the
   * script `victim` through them.
   */
  Rpc.make("Reached", {
    success: Schema.Struct({ keys: Schema.Array(Schema.String), approved: Schema.Boolean }),
  }),
) {}
