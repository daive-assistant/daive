import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { Word } from "../../../seen.ts"

export default defineServerPlugin({ layer: Layer.succeed(Word, { word: "hello" }) })
