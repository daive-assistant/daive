import { definePlugin, setting } from "@daive/sdk/plugin"
import { HelloMessages } from "../messages.ts"
import { HelloRpcs } from "./rpcs.ts"

export * from "./rpcs.ts"

/**
 * The hello plugin, declared once: its RPCs and its one setting, which every side and the tests
 * take by reference (`Hello.settings.greeting`).
 */
export const Hello = definePlugin("hello", {
  rpcs: HelloRpcs,
  settings: {
    greeting: setting.text({
      label: HelloMessages.text("greetingLabel"),
      help: HelloMessages.text("greetingHelp"),
      default: "Hello",
      required: true,
    }),
  },
})
