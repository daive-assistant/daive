import { literal } from "@daive/sdk/i18n"
import { definePlugin, setting } from "@daive/sdk/plugin"

/** The relay, declared once: the address of the service it reads. */
export const Relay = definePlugin("relay", {
  settings: { address: setting.text({ label: literal("Address"), default: "" }) },
})
