import { definePlugin, notice } from "@daive/sdk/plugin"
import { ScriptMessages } from "../messages.ts"
import { ScriptRpcs } from "./rpcs.ts"

/**
 * The scripts plugin, declared once: its RPCs, which every side and the tests take by reference,
 * and the notice of what a script tells me (`message`).
 */
export const ScriptsPlugin = definePlugin("scripts", {
  rpcs: ScriptRpcs,
  notices: {
    message: notice({
      label: ScriptMessages.text("notice.message"),
      help: ScriptMessages.text("notice.messageHelp"),
      level: "info",
    }),
  },
})
