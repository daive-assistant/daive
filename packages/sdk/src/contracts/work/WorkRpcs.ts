import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { KeyedChange } from "../values/KeyedChange.ts"
import { Refused } from "../values/Refused.ts"
import { WorkNode, WorkRoot } from "./WorkNode.ts"

/** What changed in a tree of work (`WatchWork`): the first is a reset, then each change by key. */
export const WorkChange = KeyedChange(WorkNode)
export type WorkChange = typeof WorkChange.Type

/** The tree of the work under way (`work/` of the core): one projection, every surface reads it. */
export class WorkRpcs extends RpcGroup.make(
  /**
   * The nodes under `root`: a reset at once, then each change by key, at most 4 times a second
   * and 500 nodes (what lives first, then the most recent). A session or a run Daive does not hold
   * is refused.
   */
  Rpc.make("WatchWork", {
    payload: { root: WorkRoot },
    success: WorkChange,
    error: Refused,
    stream: true,
  }),
  /**
   * Stops the node `id`: a run as its Stop does, a session's turn (its background goes on), a task
   * and what it started, my command. An id that is not a node now is refused (`unknownNode`), and
   * so is one that ended (`cannotStop`).
   */
  Rpc.make("StopWork", { payload: { id: Schema.String }, error: Refused }),
) {}
