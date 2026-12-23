import { definePlugin, setting, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { GreeterMessages } from "../messages.ts"
import { GreeterRpcs } from "./rpcs.ts"

/** The greeter, declared once: its RPCs, its setting, its secret and its tool. */
export const Greeter = definePlugin("greeter", {
  rpcs: GreeterRpcs,
  settings: {
    greeting: setting.text({
      label: GreeterMessages.text("greetingLabel"),
      help: GreeterMessages.text("greetingHelp"),
      default: "Hello",
      required: true,
    }),
    apiKey: setting.secret({
      label: GreeterMessages.text("apiKeyLabel"),
      help: GreeterMessages.text("apiKeyHelp"),
      sentTo: "https://greetings.example.com",
    }),
  },
  tools: {
    greet: tool({
      description: "Greets someone by name.",
      parameters: Schema.Struct({
        name: Schema.String.annotate({ description: "Who to greet." }),
      }),
    }),
  },
})
