import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { SkillsPlugin } from "../shared/plugin.ts"

/** The server side of Skills. */
export default defineServerPlugin(SkillsPlugin, { layer: Layer.empty })
