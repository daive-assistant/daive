import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Subject } from "../actions/Action.ts"
import { Refused } from "../values/Refused.ts"
import { Space, SpaceDraft, SpaceSummary, SpaceView } from "./Space.ts"

/** The spaces of the Focus mode. */
export class SpaceRpcs extends RpcGroup.make(
  /** Every space, in my order, at once and on every change. */
  Rpc.make("WatchSpaces", { success: Schema.Array(SpaceSummary), stream: true }),
  /** What the space `id` shows, at once and on every change. */
  Rpc.make("WatchSpace", {
    payload: { id: Schema.String },
    success: SpaceView,
    error: Refused,
    stream: true,
  }),
  /** Saves a space: a new one when `id` is `null`. */
  Rpc.make("SaveSpace", {
    payload: { id: Schema.NullOr(Schema.String), draft: SpaceDraft },
    success: Space,
    error: Refused,
  }),
  /** Removes the space `id`: its targets, its runs and Buddy's session stay where they are. */
  Rpc.make("RemoveSpace", { payload: { id: Schema.String }, error: Refused }),
  /** Puts the space `id` aside, or brings it back. */
  Rpc.make("ParkSpace", {
    payload: { id: Schema.String, parked: Schema.Boolean },
    error: Refused,
  }),
  /** The run `run` was launched from the space `id`: it belongs to it, whatever it works on. */
  Rpc.make("KeepSpaceRun", {
    payload: { id: Schema.String, run: Schema.String },
    error: Refused,
  }),
  /** Buddy's session of the space `id`: the one it has, else a new one (always, when `fresh`). */
  Rpc.make("OpenSpaceBuddy", {
    payload: { id: Schema.String, fresh: Schema.optionalKey(Schema.Boolean) },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /**
   * Lets Buddy start `subject` alone in the space `id`, as the action is now (`digest`, what I
   * saw), or makes it ask again (`digest: null`). Refused when the action changed since I saw it.
   */
  Rpc.make("LetSpaceAlone", {
    payload: {
      id: Schema.String,
      subject: Subject,
      digest: Schema.NullOr(Schema.String),
    },
    error: Refused,
  }),
  /** How free Buddy is in the space `id`: whether news wakes it, how many runs a day alone. */
  Rpc.make("SetSpaceBuddy", {
    payload: { id: Schema.String, awake: Schema.Boolean, alonePerDay: Schema.Int },
    error: Refused,
  }),
) {}
