import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { ToolsPlugin } from "../shared/plugin.ts"

/** The server side of MCP Tools. */
export default defineServerPlugin(ToolsPlugin, { layer: Layer.empty })
