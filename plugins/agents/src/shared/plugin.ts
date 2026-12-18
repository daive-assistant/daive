import { definePlugin } from "@daive/sdk/plugin"
import { AgentRpcs } from "./rpcs.ts"

/** The agents plugin, declared once: its RPCs, which every side and the tests take by reference. */
export const AgentsPlugin = definePlugin("agents", { rpcs: AgentRpcs })
