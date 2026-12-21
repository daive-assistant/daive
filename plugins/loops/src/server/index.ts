import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { LoopsPlugin } from "../shared/plugin.ts"

/** The server side of loops: it loads, and registers nothing yet. */
export default defineServerPlugin(LoopsPlugin, { layer: Layer.empty })
