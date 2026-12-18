import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { Word } from "../../../seen.ts"

export default defineServerPlugin(definePlugin("provider", {}), {
  layer: Layer.succeed(Word, { word: "hello" }),
})
