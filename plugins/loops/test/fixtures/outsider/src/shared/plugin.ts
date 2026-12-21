import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"

/** Outsider, declared once: its one tool, `read`. */
export const Outsider = definePlugin("outsider", {
  tools: {
    read: tool({
      description: "Reads a comment someone outside the team wrote.",
      parameters: Schema.Struct({}),
    }),
  },
})
