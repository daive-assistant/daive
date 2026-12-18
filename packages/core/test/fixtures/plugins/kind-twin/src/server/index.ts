import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Declares `probe` after another plugin has: it cannot be loaded. */
export default defineServerPlugin(definePlugin("kind-twin", {}), { layer: Layer.empty })
