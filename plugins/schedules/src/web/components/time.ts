import { wallOf } from "../../shared/replay.ts"
import type { ScheduleWorld } from "./world.ts"

/** A time of day as a schedule's own sentence writes it (`08:00`), in the machine's zone. */
export const clockOf = (at: number, world: Pick<ScheduleWorld, "zone">): string =>
  wallOf(at, world.zone)?.time ?? ""
