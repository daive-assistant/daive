import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { EventFilter, EventKind, EventsView } from "./Event.ts"

/** The events: read only; their owners record them. */
export class EventRpcs extends RpcGroup.make(
  /** The events kept that pass the filter, newest first, and every name kept: then on each new one. */
  Rpc.make("WatchEvents", { payload: { filter: EventFilter }, success: EventsView, stream: true }),
  /** Every kind of event declared now: then on each change. */
  Rpc.make("WatchEventKinds", { success: Schema.Array(EventKind), stream: true }),
) {}
