import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { TemplatesPlugin } from "../shared/plugin.ts"

/** The server side of Templates. */
export default defineServerPlugin(TemplatesPlugin, { layer: Layer.empty })
