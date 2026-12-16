import { defineMessages } from "../../i18n/index.ts"

/**
 * What the notifications context says, namespace `core.notifications`: the labels and help lines
 * of the core's notice kinds (Settings › Notifications), and the refusal of an undeclared kind.
 */
export const NotificationsMessages = defineMessages("core.notifications", {
  en: {
    /** A bug of its source: every kind it sends is declared first. */
    undeclaredKind: (p: { source: string; kind: string }) =>
      `${p.source} did not declare the notification kind ${p.kind}.`,
    sessionWaitingLabel: "Session waiting",
    sessionWaitingHelp: "A session waits for my approval, my answer or my review of a plan.",
    sessionFinishedLabel: "Session done",
    sessionFinishedHelp: "A session finished its answer.",
    sessionFailedLabel: "Session failed",
    sessionFailedHelp: "A session's answer stopped on an error.",
  },
})
