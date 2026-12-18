import { literal } from "@daive/sdk/contracts"
import { definePlugin, event, notice } from "@daive/sdk/plugin"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Its event is about a `thing`, and it keeps no store: it cannot be loaded. */
const StrayEvent = definePlugin("stray-event", {
  notices: {
    ghost: notice({ label: literal("Ghost"), help: literal("Never sent."), level: "info" }),
  },
  events: {
    thing: {
      changed: event({ label: literal("Thing changed"), description: "A thing changed." }),
    },
  },
})

export default defineServerPlugin(StrayEvent, { layer: Layer.empty })
