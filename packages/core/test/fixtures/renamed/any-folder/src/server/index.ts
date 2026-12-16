import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Nothing to give: that it loads from a folder not named after its id is the whole point. */
export default defineServerPlugin({ layer: Layer.empty })
