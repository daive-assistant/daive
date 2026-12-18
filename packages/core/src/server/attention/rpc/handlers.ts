import { AttentionRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Attention } from "../application/Attention.ts"

/** `AttentionRpcs`: each handler hands over to its service. */
export const AttentionHandlers = AttentionRpcs.toLayer(
  Effect.gen(function* () {
    const attention = yield* Attention
    return AttentionRpcs.of({
      WatchAttention: () => attention.view,
      SnoozeAttention: ({ id, until }) => attention.snooze(id, until),
      DoneAttention: ({ ids }) => attention.done(ids),
    })
  }),
)
