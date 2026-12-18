import { literal } from "@daive/sdk/contracts"
import { definePlugin, defineStore, event, field, notice } from "@daive/sdk/plugin"
import { TallyMessages } from "../messages.ts"
import { TallyRpcs } from "./rpcs.ts"

/**
 * The tally, declared once: its RPCs, its store (the ticks of a counter, each odd or even), the
 * events it records about a tick or the counter, a new tick told with its notice (`added`), and a
 * notice told without an event (`digest`).
 */
export const Tally = definePlugin("tally", {
  rpcs: TallyRpcs,
  store: defineStore({
    kinds: {
      tick: { id: "number", fields: { parity: "string" }, indexes: ["parity"] },
    },
    sources: {
      ticks: { label: TallyMessages.text("sourceLabel"), kinds: ["tick"] },
    },
  }),
  events: {
    tick: {
      added: event({
        label: TallyMessages.text("tickAddedEvent"),
        description: "The counter went up: a tick was added.",
        fields: { parity: field.string() },
        notice: {
          label: TallyMessages.text("tickAddedLabel"),
          help: TallyMessages.text("tickAddedHelp"),
          level: "info",
        },
      }),
      flipped: event({
        label: literal("Tick flipped"),
        description: "A tick's parity was flipped at the counter.",
        fields: { parity: field.string() },
      }),
    },
    reset: event({ label: literal("Reset"), description: "The counter was set back to zero." }),
  },
  notices: {
    digest: notice({
      label: TallyMessages.text("digestLabel"),
      help: TallyMessages.text("digestHelp"),
      level: "info",
      defaultOn: false,
    }),
  },
})
