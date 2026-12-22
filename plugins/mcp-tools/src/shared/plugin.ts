import { definePlugin } from "@daive/sdk/plugin"
import { ToolsRpcs } from "./rpcs.ts"

/**
 * The MCP Tools plugin, declared once, which every side takes by reference. It declares no tool:
 * those it gives the sessions are the person's own, made from their files. Nor a store, an event, a
 * notice or a setting: a call is a run of a script, told by the core's own notices.
 */
export const ToolsPlugin = definePlugin("mcp-tools", { rpcs: ToolsRpcs })
