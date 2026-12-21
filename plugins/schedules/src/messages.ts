import { defineMessages } from "@daive/sdk/i18n"

/**
 * The sentences of the schedules plugin: why a schedule is refused, and what is wrong with a
 * schedule's file, by field.
 */
export const ScheduleMessages = defineMessages("schedules", {
  en: {
    nav: "Schedules",

    "refused.changed": "The file changed since I opened it.",
    "refused.unknown": (p: { name: string }) => `No schedule is called ${p.name}.`,
    "refused.invalid": "This schedule has problems: fix them first.",
    "refused.write": (p: { reason: string }) => `Could not write the file: ${p.reason}`,
    "refused.once": "A one-time run is a launch: use Launch at instead.",
    "refused.tooOften": (p: { what: string }) =>
      p.what === "newSession"
        ? "A new session more than 4 times a day fills my sessions. Make it an agent."
        : "At most every 15 minutes for an action that opens Claude.",
    "refused.newer": "Written by a newer Daive: it is not rewritten.",

    "issue.label": "Give it a name.",
    "issue.action": (p: { action: string }) => `“${p.action}” does not name an action.`,
    "issue.once": "A one-time run is a launch: use Launch at instead.",
    "issue.tooOftenSession":
      "A new session more than 4 times a day fills my sessions. Make it an agent.",
    "issue.tooOftenClaude": "At most every 15 minutes for an action that opens Claude.",
    "issue.unreadable": (p: { reason: string }) => `This file is not a schedule: ${p.reason}`,
    "issue.newer": "Written by a newer Daive.",
    "issue.fileName": (p: { name: string }) =>
      `“${p.name}” cannot name a schedule: lower case, digits and dashes only.`,
  },
})

export default [ScheduleMessages]
