import { literal } from "@daive/sdk/i18n"
import { definePlugin, defineStore, event, setting } from "@daive/sdk/plugin"

/** Its one data source. */
export const SOURCE = "items"

/** Its one channel, on which its service says what changed. */
export const CHANNEL = "socket"

/**
 * The relay, declared once: the address of the service it reads, the items it keeps, the channel
 * that says what to read again (when it has a token), and the event each new item is.
 */
export const Relay = definePlugin("relay", {
  settings: {
    address: setting.text({ label: literal("Address"), default: "" }),
    token: setting.secret({ label: literal("Token"), sentTo: "address" }),
  },
  store: defineStore({
    kinds: { item: { id: "string", fields: { title: "string" } } },
    sources: { [SOURCE]: { label: literal("Items"), kinds: ["item"] } },
    channels: { [CHANNEL]: { label: literal("Connection"), sources: [SOURCE] } },
  }),
  events: {
    item: {
      added: event({
        label: literal("An item was added"),
        description: "The service has an item it did not have.",
      }),
    },
  },
})
