import { Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { LoopView } from "./loop.ts"

/**
 * The calls of a loop's page. « Try it » is not one of them: it is the core's `TryCommand`.
 * Refusals: `This loop is not waiting.`, `This loop is not waiting for me.`, `This loop has ended.`
 */
export class LoopRpcs extends RpcGroup.make(
  /** The rounds of a run, at once then on every change; `null`: no longer kept. */
  Rpc.make("WatchLoopRun", {
    payload: { run: Schema.String },
    success: Schema.NullOr(LoopView),
    error: Refused,
    stream: true,
  }),
  /** The end of what the check said after round `n`; `null`: no longer kept. */
  Rpc.make("ReadRoundOutput", {
    payload: { run: Schema.String, n: Schema.Int },
    success: Schema.NullOr(Schema.String),
    error: Refused,
  }),
  /** `now`: do not wait any longer. `goOn`: what the wait offers. Refused when there is nothing of the kind to do. */
  Rpc.make("OrderLoop", {
    payload: { run: Schema.String, order: Schema.Literals(["now", "goOn"]) },
    error: Refused,
  }),
) {}
