import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { AttentionView } from "./Attention.ts"

/**
 * What waits for me, ranked (`attention/` of the core). There is no RPC to answer: the desk
 * calls those that exist (`AnswerPermission`, `AnswerWait`, `ResumeRun`, `SendToSession`), and
 * their guards stay in one place.
 */
export class AttentionRpcs extends RpcGroup.make(
  /** The ranked view at once, then on every change of it (never twice the same). */
  Rpc.make("WatchAttention", { success: AttentionView, stream: true }),
  /**
   * Does the `done` of each line (`AttentionItem.done`): dismisses a broken run, reads a notice,
   * hides a session a restart cut. One that no longer waits, or has none, is skipped.
   */
  Rpc.make("DoneAttention", { payload: { ids: Schema.Array(Schema.String) }, error: Refused }),
) {}
