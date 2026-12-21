import { defineMessages } from "../../i18n/index.ts"

/**
 * What the notifications context says, namespace `core.notifications`: the labels and help lines
 * of the core's notice kinds (Settings › Notifications), its sessions' and its runs', and the refusal of an undeclared kind.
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
    sessionOversleptLabel: "Session overslept",
    sessionOversleptHelp:
      "A sleeping session was due long ago, while Daive was off or the machine slept: it waits for me to wake it.",
    quotaReachedLabel: "Claude's limit reached",
    quotaReachedHelp:
      "Claude's usage limit is reached: the turns of my sessions wait for it to reset.",
    runWaitingLabel: "Run waiting",
    runWaitingHelp: "A run waits for my answer.",
    runSucceededLabel: "Run done",
    runSucceededHelp: "A run ended without an error.",
    runFailedLabel: "Run failed",
    runFailedHelp: "A run stopped on an error.",
    runInterruptedLabel: "Run interrupted",
    runInterruptedHelp: "A restart of Daive cut a run, which waits for me to resume it.",
    /** An automation I let start alone no longer does: the rule's name is the person's own. */
    "notice.changed.title": (p: { rule: string }) => `“${p.rule}” no longer starts alone`,
    "notice.changed.body": "Its action changed since my yes.",
    /** An automation that starts as a dry run stopped: its dry runs wait for me to look. */
    "notice.dryRuns.title": (p: { rule: string; count: number }) =>
      `“${p.rule}” has ${p.count} dry runs to look at`,
    "notice.dryRuns.body": "It skips what happens until I look at them.",
    /** A scheduled automation I let start alone failed 3 times in a row: it asks first again. */
    "notice.fellBack.title": (p: { rule: string }) => `“${p.rule}” asks first again`,
    "notice.fellBack.body": "3 failures in a row while alone.",
  },
})
