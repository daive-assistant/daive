import { literal } from "../../../packages/sdk/src/i18n/index.ts"
import { definePlugin, setting } from "../../../packages/sdk/src/plugin/index.ts"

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
})
