import { Context, type Effect, type Stream } from "effect"
import type { AttentionInputsValue } from "../domain/facts.ts"

/**
 * The port through which the desk reads what may wait for me: the sessions held, the runs and
 * the core's unread notices, at once and on every change of one of them; and through which its
 * "done" acts on them. Its adapter is in `app/`, which sees those contexts: attention knows none
 * of them.
 */
export class AttentionInputs extends Context.Service<
  AttentionInputs,
  {
    /** The three, once each was read, then on every change of one. */
    readonly changes: Stream.Stream<AttentionInputsValue>
    /** Takes the broken run `id` out of what waits for me; nothing when it no longer waits. */
    readonly dismissRun: (id: string) => Effect.Effect<void>
    /** Marks the notices `ids` as read; one already read, or gone, is skipped. */
    readonly markRead: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  }
>()("@daive/core/server/attention/AttentionInputs") {}
