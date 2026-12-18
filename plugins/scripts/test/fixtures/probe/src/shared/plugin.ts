import { literal } from "@daive/sdk/i18n"
import { definePlugin, setting } from "@daive/sdk/plugin"
import { ProbeRpcs } from "./rpcs.ts"

/** The probe, declared once: its RPCs, and a secret of the vault, which no script may show. */
export const Probe = definePlugin("probe", {
  rpcs: ProbeRpcs,
  settings: {
    token: setting.secret({
      label: literal("Token"),
      help: literal("A secret of the vault, which no script may show."),
    }),
  },
})
