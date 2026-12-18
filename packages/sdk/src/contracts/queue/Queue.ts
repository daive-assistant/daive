import { Schema } from "effect"
import { Claims, Hold, RunStatus } from "../runs/Run.ts"
import { QuotaKind } from "../sessions/Quota.ts"
import { Text } from "../values/Text.ts"

/**
 * Why a queued run does not start now, as `admit` deduces it: never written in a run.
 * - `Approval`: it waits for my yes to its plan (a rule that asks, a plan that changed).
 * - `KindMissing`: the plugin of its action kind is not here; it goes by itself when it comes back.
 * - `Reloading`: the plugin of its action kind is being swapped for its new code; it goes by itself
 *   once the swap ends.
 * - `Paused`: the whole queue (`all`), or only what starts alone (`alone`); `until`: held alone
 *   until then (`automations.pausedUntil`), not paused.
 * - `Unreachable`: its target did not answer `UNREACHABLE_TRIES` times; it waits for my Retry.
 * - `Later`: not before `at` (my "not before", or a target that did not answer yet).
 * - `Quota`: its kind opens a session and Claude's limit is reached until `resetsAt`; or, with
 *   `yielding`, it starts alone and leaves the room to my work: that window is past the share I
 *   set (`automations.quotaYieldAt`) until `resetsAt`.
 * - `Target`: another family holds the same target of an `exclusive` action.
 * - `Folder`: another family writes in this folder (`run` took it).
 * - `Slot`: the places are taken; `alone`: those of what starts alone.
 */
export const HoldReason = Schema.TaggedUnion({
  Approval: { note: Schema.NullOr(Text) },
  KindMissing: { kind: Schema.String },
  Reloading: { plugin: Schema.String },
  Paused: { only: Schema.Literals(["all", "alone"]), until: Schema.optionalKey(Schema.Number) },
  Unreachable: { note: Schema.NullOr(Text) },
  Later: { at: Schema.Number, note: Schema.NullOr(Text) },
  Quota: {
    resetsAt: Schema.Number,
    yielding: Schema.NullOr(Schema.Struct({ window: QuotaKind, utilization: Schema.Number })),
  },
  Target: { run: Schema.String },
  Folder: { folder: Schema.String, run: Schema.String },
  Slot: { working: Schema.Number, atOnce: Schema.Number, alone: Schema.Boolean },
})
export type HoldReason = typeof HoldReason.Type

/** A run as the gate sees it: facts only, no name and no target (those come from `WatchRuns`). */
export const GateRun = Schema.Struct({
  id: Schema.String,
  /** The run it is a step of; also the live run whose session launched it. */
  parent: Schema.NullOr(Schema.String),
  /** Its action kind (`agent`). */
  kind: Schema.String,
  /** Its `subjectKey`, for the typical duration. */
  subject: Schema.String,
  status: RunStatus,
  createdAt: Schema.Number,
  startedAt: Schema.NullOr(Schema.Number),
  updatedAt: Schema.Number,
  /** It was started alone (a rule's or a plugin's run nobody launched by hand). */
  alone: Schema.Boolean,
  claims: Claims,
  hold: Schema.NullOr(Hold),
})
export type GateRun = typeof GateRun.Type

/**
 * What starts alone and opens Claude leaves to my work: the window (`window`) at `utilization`
 * percent, past the share I set, and its reset at `until`.
 */
export const QuotaYield = Schema.Struct({
  until: Schema.Number,
  window: QuotaKind,
  utilization: Schema.Number,
})
export type QuotaYield = typeof QuotaYield.Type

/** The limits of the gate: places, pauses and Claude's limit. */
export const GateLimits = Schema.Struct({
  /** Places for every run (`runs.atOnce`). */
  atOnce: Schema.Number,
  /** Places what starts alone may take (`automations.atOnce`). */
  aloneAtOnce: Schema.Number,
  /** Nothing new starts (`runs.paused`). */
  paused: Schema.Boolean,
  /** Nothing new starts alone (`automations.paused`, or `pausedUntil` still to come). */
  alonePaused: Schema.Boolean,
  /**
   * Until when what starts alone is held (`automations.pausedUntil`), when that is what holds it
   * and not the pause; absent or `null` otherwise.
   */
  alonePausedUntil: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  /** Until when Claude's limit is reached; `null`: not reached, or unknown. */
  quotaUntil: Schema.NullOr(Schema.Number),
  /** What starts alone and opens Claude leaves the room to me; `null`: no, or unknown. */
  quotaYield: Schema.NullOr(QuotaYield),
})
export type GateLimits = typeof GateLimits.Type

/** Everything the gate decides on: the page, the pill and the server call `admit` on the same. */
export const GateState = Schema.Struct({
  /** Every run not ended, and every ended run whose root has not ended. */
  runs: Schema.Array(GateRun),
  /** The action kinds registered now. */
  kinds: Schema.Array(Schema.String),
  /** The action kinds of the runs whose plugin is being swapped now, each with that plugin. */
  reloading: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  limits: GateLimits,
})
export type GateState = typeof GateState.Type

/** What `WatchQueue` sends: facts, never reasons. */
export const QueueView = Schema.Struct({
  state: GateState,
  /** Typical durations in ms, by `subjectKey`, then by kind (`agent:`). */
  typicalMs: Schema.Record(Schema.String, Schema.Number),
  /** `false` until the kinds are registered, 60 s at most. */
  ready: Schema.Boolean,
})
export type QueueView = typeof QueueView.Type
