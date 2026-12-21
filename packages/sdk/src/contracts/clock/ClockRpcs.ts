import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** How many days of presence `ListPresence` reads at most. */
export const PRESENCE_DAYS = 14

/** How many spans of presence the clock keeps at most. */
export const PRESENCE_SPANS = 500

/**
 * Daive was running from `from` to `to` (it looked at the clock all along, at most every 30 s);
 * `after`: why it was not just before: `off` (Daive was not running), `asleep` (the machine
 * slept), `null` for the first span known.
 */
export const Span = Schema.Struct({
  from: Schema.Number,
  to: Schema.Number,
  after: Schema.NullOr(Schema.Literals(["off", "asleep"])),
})
export type Span = typeof Span.Type

/**
 * What the clock tells live: when its presence last changed (a span began), so that a page reads
 * `ListPresence` again then, and not each time the current span grows; `null` before its first
 * look.
 */
export const ClockView = Schema.Struct({ presenceChangedAt: Schema.NullOr(Schema.Number) })
export type ClockView = typeof ClockView.Type

/** The clock of the core, as a page reads it: when Daive ran. */
export class ClockRpcs extends RpcGroup.make(
  /** What the clock tells: at once, then on each change. */
  Rpc.make("WatchClock", { success: ClockView, stream: true }),
  /** When Daive ran over the last `days` days (`PRESENCE_DAYS` at most), the oldest first. */
  Rpc.make("ListPresence", {
    payload: {
      days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: PRESENCE_DAYS })),
    },
    success: Schema.Array(Span),
  }),
) {}
