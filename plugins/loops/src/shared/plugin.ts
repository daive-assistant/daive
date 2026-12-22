import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { LoopRpcs } from "./rpcs.ts"

/**
 * The loops plugin, declared once, which every side takes by reference. It declares no settings,
 * store, events nor notices: a loop is a run of the core, told by the core's own notices. Its calls
 * are those of its pages and of a loop's panel (`LoopRpcs`); its one tool, `check`, is given only to the session a
 * loop works in, which the model sees as `mcp__daive__loops_check`.
 */
export const LoopsPlugin = definePlugin("loops", {
  rpcs: LoopRpcs,
  tools: {
    check: tool({
      description:
        "Runs this loop's check now, the same command Daive measures each round with, and returns its exit code, " +
        "the number Daive reads and the end of its output. Use it instead of running the check in Bash.",
      parameters: Schema.Struct({}),
    }),
  },
})
