import { definePlugin, defineStore, event, field, setting } from "@daive/sdk/plugin"
import { IncidentsMessages as M } from "../messages.ts"
import { IMPACTS, IncidentsRpcs } from "./rpcs.ts"

export * from "./rpcs.ts"

/** The one instance of the source `open`. */
export const OPEN_KEY = "all"

/**
 * The incidents plugin, declared once: its RPCs, settings, store and events, which every side and
 * the tests take by reference (`Incidents.settings.token`, `Incidents.events.incident.opened`).
 */
export const Incidents = definePlugin("incidents", {
  rpcs: IncidentsRpcs,
  settings: {
    url: setting.url({
      label: M.text("settings.url"),
      required: true,
      placeholder: "https://status.example.com",
    }),
    token: setting.secret({ label: M.text("settings.token"), required: true }),
    pollEverySeconds: setting.number({
      label: M.text("settings.poll"),
      default: 60,
      min: 15,
      max: 3600,
      step: 1,
    }),
  },
  store: defineStore({
    kinds: { incident: { id: "string", fields: { impact: "string" } } },
    sources: { open: { label: M.text("source.open"), kinds: ["incident"] } },
  }),
  events: {
    // A group named after a kind of the store: each event is about one of its rows.
    incident: {
      opened: event({
        label: M.text("event.opened"),
        description: "An incident was opened on the status page.",
        fields: { impact: field.choice(IMPACTS) },
        notice: {
          level: "attention",
          label: M.text("notice.opened"),
          help: M.text("notice.opened.help"),
        },
      }),
      resolved: event({
        label: M.text("event.resolved"),
        description: "An incident of the status page was resolved.",
        notice: {
          level: "success",
          label: M.text("notice.resolved"),
          help: M.text("notice.resolved.help"),
        },
      }),
    },
  },
})
