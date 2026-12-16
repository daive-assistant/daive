import { literal } from "@daive/sdk/contracts"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Its event is about a `thing`, and it keeps no store: it cannot be loaded. */
export default defineServerPlugin({
  layer: Layer.empty,
  notices: [
    { kind: "ghost", label: literal("Ghost"), help: literal("Never sent."), level: "info" },
  ],
  events: [
    {
      name: "thing.changed",
      label: literal("Thing changed"),
      description: "A thing changed.",
      entity: "thing",
    },
  ],
})
