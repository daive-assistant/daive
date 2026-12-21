/**
 * The radar context: two of my sessions that change the same lines in two checkouts of one
 * repository, found within the minute by a dry merge of snapshots in Daive's own store. It reads
 * the sessions whole (`HeldSessions`), the workspaces and git (`GitSnapshots`, `GitReads`), and
 * writes nothing in a repository.
 */
import { Layer } from "effect"
import { DryMerges } from "./application/DryMerges.ts"
import { Radar } from "./application/Radar.ts"

export { DryMerges, type RadarSnapshot, type Reading } from "./application/DryMerges.ts"
export { Radar } from "./application/Radar.ts"
export { RADAR_FILE_NAME } from "./domain/radarFile.ts"
export { RadarHandlers } from "./rpc/handlers.ts"

/** Every service of the context. Needs `HeldSessions`, `Workspaces`, `GitReads`, `GitSnapshots`, `Home`. */
export const RadarLive = Radar.layer.pipe(Layer.provideMerge(DryMerges.layer))
