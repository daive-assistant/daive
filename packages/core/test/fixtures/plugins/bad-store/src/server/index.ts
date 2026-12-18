import { literal } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"

/** Its store cannot be one: a kind is named in lower case, without a space. */
export default defineServerPlugin(definePlugin("bad-store", {}), {
  layer: Layer.empty,
  store: {
    kinds: { "Bad Kind": { id: "string", fields: {} } },
    sources: { all: { label: literal("All"), kinds: ["Bad Kind"] } },
  },
})
