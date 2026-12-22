import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { ToolMakerRpcs } from "./rpcs.ts"

/** The tool maker, declared once: its RPCs, and one tool of its handle, whose name is taken. */
export const ToolMaker = definePlugin("tool-maker", {
  rpcs: ToolMakerRpcs,
  tools: {
    declared: tool({ description: "Declared in the handle.", parameters: Schema.Struct({}) }),
  },
})
