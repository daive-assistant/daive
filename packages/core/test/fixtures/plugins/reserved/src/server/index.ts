import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Nothing wrong but its id: what the person writes with it would land in the project's seeds. */
export default defineServerPlugin({ layer: Layer.empty })
