import { definePlugin } from "@daive/sdk/plugin"
import { WorkflowRpcs } from "./rpcs.ts"

/** The workflows plugin, declared once: its RPCs, which every side and the tests take by reference. */
export const WorkflowsPlugin = definePlugin("workflows", { rpcs: WorkflowRpcs })
