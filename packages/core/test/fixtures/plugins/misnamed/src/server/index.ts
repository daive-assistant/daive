import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Its handle names it `misnamd`, its manifest `misnamed`: it cannot be loaded, and says why. */
export default defineServerPlugin(definePlugin("misnamd", {}), { layer: Layer.empty })
