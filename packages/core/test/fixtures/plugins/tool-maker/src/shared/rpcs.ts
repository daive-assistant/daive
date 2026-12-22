import { InputSpec, Refused, Subject } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** The plugin's own RPCs, which the tests call on its WebSocket. */
export class ToolMakerRpcs extends RpcGroup.make(
  /** Gives the sessions the tool `name`, which launches `subject`; in place of one of that name. */
  Rpc.make("Make", {
    payload: {
      name: Schema.String,
      description: Schema.String,
      inputs: Schema.Array(InputSpec),
      subject: Subject,
      timeoutSeconds: Schema.optionalKey(Schema.Number),
    },
    error: Refused,
  }),
  /** Takes the tool `name` back. */
  Rpc.make("Unmake", { payload: { name: Schema.String } }),
  /** What `ToolRun` said of each run its tools launched, in order. */
  Rpc.make("Ends", {
    success: Schema.Array(
      Schema.Struct({
        run: Schema.String,
        status: Schema.String,
        error: Schema.NullOr(Schema.String),
        log: Schema.String,
        readOutside: Schema.Boolean,
      }),
    ),
  }),
) {}
