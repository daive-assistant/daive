import { definePlugin, setting, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { HelloMessages } from "../messages.ts"
import { HelloRpcs } from "./rpcs.ts"

export * from "./rpcs.ts"

/**
 * The hello plugin, declared once: its RPCs, its one setting and its one tool, which every side
 * and the tests take by reference (`Hello.settings.greeting`, `Hello.tools.greet`).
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
  tools: {
    greet: tool({
      description: "Greets someone by name, and counts the greeting.",
      parameters: Schema.Struct({
        name: Schema.String.annotate({ description: "Who to greet." }),
      }),
    }),
  },
})
