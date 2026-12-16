import { literal } from "@daive/sdk/i18n"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Nothing but its settings: what its sandbox entry seeds. */
export default defineServerPlugin({
  layer: Layer.empty,
  settings: [
    { type: "text", name: "greeting", label: literal("Greeting"), default: "Hello" },
    { type: "secret", name: "apiKey", label: literal("API key") },
  ],
})
