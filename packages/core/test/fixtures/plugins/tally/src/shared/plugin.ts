import { definePlugin } from "@daive/sdk/plugin"
import { TallyRpcs } from "./rpcs.ts"

/** The tally, declared once: its RPCs. */
export const Tally = definePlugin("tally", { rpcs: TallyRpcs })
