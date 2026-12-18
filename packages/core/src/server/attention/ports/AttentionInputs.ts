import { Context, type Stream } from "effect"
import type { AttentionInputsValue } from "../domain/facts.ts"

/**
 * The port through which the desk reads what may wait for me: the sessions held, the runs and
 * the core's unread notices, at once and on every change of one of them. Its adapter is in
 * `app/`, which sees those contexts: attention knows none of them.
 */
export class AttentionInputs extends Context.Service<
  AttentionInputs,
  {
    /** The three, once each was read, then on every change of one. */
    readonly changes: Stream.Stream<AttentionInputsValue>
  }
>()("@daive/core/server/attention/AttentionInputs") {}
