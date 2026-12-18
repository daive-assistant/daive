import { definePlugin, setting } from "@daive/sdk/plugin"
import { GreeterMessages } from "../messages.ts"
import { GreeterRpcs } from "./rpcs.ts"

/** The greeter, declared once: its RPCs, its setting and its secret. */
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
    }),
  },
})
