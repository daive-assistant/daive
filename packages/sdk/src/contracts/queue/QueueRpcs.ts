import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { LaunchRequest, Need } from "../launch/Launch.ts"
import { Refused } from "../values/Refused.ts"
import { QueueView } from "./Queue.ts"
import { MoveTo } from "./rank.ts"

/**
 * How a queued run starts.
 * - `InTurn`: when the gate admits it; also clears its "not before" and the times its target did
 *   not answer (Retry).
 * - `Now`: past the places, the pause, the hour, the order and Claude's limit; `over`: I was told
 *   another family holds its folder or its target, and start it all the same.
 * - `NotBefore`: in its turn, not before `at`.
 */
export const RunStart = Schema.TaggedUnion({
  InTurn: {},
  Now: { over: Schema.Boolean },
  NotBefore: { at: Schema.Number },
})
export type RunStart = typeof RunStart.Type

/** The most runs one batch (`LaunchMany`) launches. */
export const LAUNCH_MANY_AT_MOST = 200

/**
 * What a batch made: its `group` (the label each of its runs carries, `Run.group`), the runs it
 * launched in the order of the requests, and those it refused, by their index in the requests,
 * with what each needs.
 */
export const LaunchedMany = Schema.Struct({
  group: Schema.String,
  launched: Schema.Array(Schema.String),
  refused: Schema.Array(Schema.Struct({ index: Schema.Number, needs: Schema.Array(Need) })),
})
export type LaunchedMany = typeof LaunchedMany.Type

/**
 * The queue of the runs: one ordered list, one gate. None of these is offered to a plugin nor to
 * Claude: a session may queue a run, never move, approve or start one.
 */
export class QueueRpcs extends RpcGroup.make(
  /** Facts, never reasons: the page calls `admit` and `forecast` on them, as the server does. */
  Rpc.make("WatchQueue", { success: QueueView, stream: true }),
  /** Moves queued roots, in the order they had; refused when the run named by `to` left. */
  Rpc.make("MoveRuns", {
    payload: { ids: Schema.Array(Schema.String), to: MoveTo },
    error: Refused,
  }),
  Rpc.make("SetRunStart", { payload: { id: Schema.String, start: RunStart }, error: Refused }),
  /**
   * My go-ahead to queued runs that wait for it. `seen` is `Run.request.seen` as the page showed
   * it: another plan is not what I approve, and comes back in `changed`.
   */
  Rpc.make("ApproveRuns", {
    payload: {
      runs: Schema.Array(Schema.Struct({ id: Schema.String, seen: Schema.String })),
    },
    success: Schema.Struct({ changed: Schema.Array(Schema.String) }),
    error: Refused,
  }),
  /**
   * A batch, mine: one run per request (each planned again and checked as `Launch` does), at most
   * `LAUNCH_MANY_AT_MOST`, all labelled with one `group`, queued one after the other. A refused one
   * never stops the others; refused whole only past the most.
   */
  Rpc.make("LaunchMany", {
    payload: { requests: Schema.Array(LaunchRequest), start: RunStart },
    success: LaunchedMany,
    error: Refused,
  }),
) {}
