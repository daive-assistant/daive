import { literal } from "@daive/sdk/i18n"
import { definePlugin, defineStore, setting } from "@daive/sdk/plugin"

/** Its one data source. */
export const SOURCE = "items"

/** The relay, declared once: the address of the service it reads, and the items it keeps. */
export const Relay = definePlugin("relay", {
  settings: { address: setting.text({ label: literal("Address"), default: "" }) },
  store: defineStore({
    kinds: { item: { id: "string", fields: { title: "string" } } },
    sources: { [SOURCE]: { label: literal("Items"), kinds: ["item"] } },
  }),
})
