import { Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** What a write of Probe posted: the note, and the text as it left. */
export const Posted = Schema.Struct({ note: Schema.String, body: Schema.String })

/** Probe's own RPCs, which the tests of Scripts call on its WebSocket. */
export class ProbeRpcs extends RpcGroup.make(
  /** Records the custom event `custom.ping`, about nothing: my rules on it fire. Its id. */
  Rpc.make("Ping", { success: Schema.String, error: Refused }),
  /** Launches the script `script` on the workspace `workspace` alone, as a plugin's trigger. */
  Rpc.make("Trigger", {
    payload: { script: Schema.String, workspace: Schema.String },
    success: Schema.String,
    error: Refused,
  }),
  /** Every write that left, in order. */
  Rpc.make("Posted", { success: Schema.Array(Posted) }),
) {}
