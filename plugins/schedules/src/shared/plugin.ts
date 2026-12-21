import { definePlugin } from "@daive/sdk/plugin"
import { ScheduleRpcs } from "./rpcs.ts"

/**
 * The schedules plugin, declared once: its RPCs, which every side and the tests take by reference.
 * It declares no events, store, notices nor settings: what it keeps are files and the core's rules.
 */
export const SchedulesPlugin = definePlugin("schedules", { rpcs: ScheduleRpcs })
