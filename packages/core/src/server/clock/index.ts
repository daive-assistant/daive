/**
 * The clock context: one clock for everything in Daive that waits for a time. Its alarms belong to
 * their owners, which `app/` wires (the rules, the sessions); it knows nobody, and records only
 * what it saw of the machine (`core.clock.slept`) and when Daive ran (its presence).
 */
import { Layer } from "effect"
import { SystemZone } from "./adapters/SystemZone.ts"
import { Alarms } from "./application/Alarms.ts"

export { SystemZone } from "./adapters/SystemZone.ts"
export { Alarms, RING_WAIT } from "./application/Alarms.ts"
export { CLOCK_FILE_NAME, CLOCK_FILE_VERSION, ClockFile } from "./domain/clockFile.ts"
export { LocalZone } from "./ports/LocalZone.ts"
export { ClockHandlers } from "./rpc/handlers.ts"

/** The clock of the home, in the machine's zone. Needs `Home`, `Events` and the file system. */
export const AlarmsLive = Alarms.layer.pipe(Layer.provideMerge(SystemZone))
