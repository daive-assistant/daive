import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** The server side of Scripts: nothing yet. */
export default defineServerPlugin({
  layer: Layer.empty,
})
