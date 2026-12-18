import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Nothing to give: that it loads from the file its package's `exports` name is the whole point. */
export default defineServerPlugin(definePlugin("parcel", {}), { layer: Layer.empty })
