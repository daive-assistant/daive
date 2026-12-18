import { Schema } from "effect"
import { literal } from "../../../packages/sdk/src/i18n/index.ts"
import {
  definePlugin,
  defineStore,
  event,
  field,
  setting,
  tool,
} from "../../../packages/sdk/src/plugin/index.ts"

const label = literal("A setting")

/** A plugin as its author declares it, which the faulty files below misuse, one mistake each. */
export const Incidents = definePlugin("incidents", {
  settings: {
    url: setting.url({ label, required: true }),
    token: setting.secret({ label, required: true }),
    pollEverySeconds: setting.number({ label, default: 60, min: 15, max: 3600, step: 1 }),
    impact: setting.select({
      label,
      options: [
        { value: "minor", label },
        { value: "major", label },
        { value: "critical", label },
      ],
      default: "minor",
    }),
  },
  store: defineStore({
    kinds: { incident: { id: "string", fields: { impact: "string" } } },
    sources: { open: { label, kinds: ["incident"] } },
  }),
  events: {
    incident: {
      opened: event({
        label,
        description: "An incident was opened on the status page.",
        fields: { impact: field.choice(["minor", "major", "critical"]) },
        notice: { level: "attention", label, help: label },
      }),
      resolved: event({ label, description: "An incident of the status page was resolved." }),
    },
  },
  tools: {
    acknowledge: tool({
      description: "Acknowledges an incident of the status page.",
      parameters: Schema.Struct({ id: Schema.String, note: Schema.optionalKey(Schema.String) }),
    }),
  },
})
