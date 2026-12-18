import { defineMessages } from "@daive/sdk/i18n"

/** What the incidents plugin says, namespace `incidents`. */
export const IncidentsMessages = defineMessages("incidents", {
  en: {
    title: "Incidents",
    empty: "No incident is open",
    notConnected: "No status page yet",
    notConnectedHelp: "Set its address and token in Settings › Plugins › Incidents.",
    unreadable: "The incidents could not be read",
    started: (p: { when: string }) => `Started ${p.when}`,
    "impact.minor": "Minor",
    "impact.major": "Major",
    "impact.critical": "Critical",
    "sync.reading": "Reading the status page",
    "sync.never": "Not synced yet",
    "sync.at": (p: { when: string }) => `Synced ${p.when}`,
    "sync.failing": "The status page cannot be read",
    "settings.url": "Address",
    "settings.token": "Token",
    "settings.poll": "Read every (seconds)",
    "source.open": "Open incidents",
    "event.opened": "Incident opened",
    "event.resolved": "Incident resolved",
    "notice.opened": "An incident opened",
    "notice.opened.help": "An incident was opened on the status page.",
    "notice.opened.title": (p: { impact: string }) => `A ${p.impact} incident opened`,
    "notice.resolved": "An incident was resolved",
    "notice.resolved.help": "An open incident of the status page was resolved.",
    "cue.empty": "Every incident is resolved",
    "cue.many": "Many incidents are open",
    "cue.change": "An incident opens",
  },
})

export default [IncidentsMessages]
