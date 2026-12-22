import { Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { MyScript } from "../../../../../src/shared/myScript.ts"

/** User's own RPCs, which the tests of Scripts call on its WebSocket. */
export class UserRpcs extends RpcGroup.make(
  /**
   * The services of Scripts this plugin's layer was given, by key, and whether it approved the
   * script `victim` through them.
   */
  Rpc.make("Reached", {
    success: Schema.Struct({ keys: Schema.Array(Schema.String), approved: Schema.Boolean }),
  }),
  /** My scripts, as Scripts gives them to the plugins that use it (`MyScripts`), as they change. */
  Rpc.make("WatchMine", { success: Schema.Array(MyScript), stream: true }),
  /** Gives every session the tool of the script `script`, named after it, which runs it. */
  Rpc.make("Promote", { payload: { script: Schema.String }, error: Refused }),
) {}
