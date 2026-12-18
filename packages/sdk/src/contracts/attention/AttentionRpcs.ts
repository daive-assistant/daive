import { Rpc, RpcGroup } from "effect/rpc"
import { AttentionView } from "./Attention.ts"

/**
 * What waits for me, ranked (`attention/` of the core). There is no RPC to answer: the desk
 * calls those that exist (`AnswerPermission`, `AnswerWait`, `ResumeRun`, `SendToSession`), and
 * their guards stay in one place.
 */
export class AttentionRpcs extends RpcGroup.make(
  /** The ranked view at once, then on every change of it (never twice the same). */
  Rpc.make("WatchAttention", { success: AttentionView, stream: true }),
) {}
