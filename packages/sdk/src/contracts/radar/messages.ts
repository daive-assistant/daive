import { defineMessages } from "../../i18n/index.ts"

/** What the collision radar says, namespace `core.radar`: why it is off, why it refuses. */
export const RadarMessages = defineMessages("core.radar", {
  en: {
    gitTooOld: (p: { version: string }) =>
      `The collision radar needs a newer git (found ${p.version}).`,
    gitMissing: "The collision radar needs git, and it could not run.",
    gone: "No longer clashes.",
    changed: "It changed while you were looking. Here is the new version.",
    noSession: "This side has no session any more.",
  },
})
