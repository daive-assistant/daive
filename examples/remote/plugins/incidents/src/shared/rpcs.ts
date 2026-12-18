import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

export const IMPACTS = ["minor", "major", "critical"] as const

/** An incident as the status page's API gives it, and as the page shows it. */
export const Incident = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  impact: Schema.Literals(IMPACTS),
  status: Schema.Literals(["open", "resolved"]),
  startedAt: Schema.String,
})
export type Incident = typeof Incident.Type

/** The open incidents, now and on every change. */
export class IncidentsRpcs extends RpcGroup.make(
  Rpc.make("WatchIncidents", { success: Schema.Array(Incident), stream: true }),
) {}
