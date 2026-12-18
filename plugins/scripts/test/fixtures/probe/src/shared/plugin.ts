import { literal } from "@daive/sdk/i18n"
import { definePlugin, defineStore, setting } from "@daive/sdk/plugin"
import { ProbeRpcs } from "./rpcs.ts"

/**
 * The probe, declared once: its RPCs, a secret of the vault, which no script may show, and its
 * store, whose notes are written by people outside.
 */
export const Probe = definePlugin("probe", {
  rpcs: ProbeRpcs,
  settings: {
    token: setting.secret({
      label: literal("Token"),
      help: literal("A secret of the vault, which no script may show."),
    }),
  },
  // What it keeps of its notes: their text, and how many writes were posted on each.
  store: defineStore({
    kinds: { note: { id: "string", fields: { body: "string", posts: "number" } } },
    sources: { synced: { label: literal("The notes"), kinds: ["note"] } },
  }),
})
