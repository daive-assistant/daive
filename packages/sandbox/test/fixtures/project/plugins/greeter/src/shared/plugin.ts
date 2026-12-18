import { literal } from "@daive/sdk/i18n"
import { definePlugin, setting } from "@daive/sdk/plugin"

/** The greeter, declared once: its setting and its secret, which its sandbox entry seeds. */
export const Greeter = definePlugin("greeter", {
  settings: {
    greeting: setting.text({ label: literal("Greeting"), default: "Hello" }),
    apiKey: setting.secret({ label: literal("API key") }),
  },
})
