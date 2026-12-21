import { type NoticeKind, NotificationsMessages, TriggersMessages } from "@daive/sdk/contracts"

/** What a notice about a session says: it waits for the person, its turn ended, or it failed. */
export type SessionNoticeOf = "waiting" | "finished" | "failed" | "overslept"

/** The kind of the core's notice about a session: `session.waiting`, `session.finished`… */
export const sessionNoticeKind = (of: SessionNoticeOf): string => `session.${of}`

/** The key of the notices about the session `id`: one per session, its latest state. */
export const sessionNoticeKey = (id: string): string => `session:${id}`

/**
 * The kinds of the core's notices about a run, by the status it enters: sent by the runs (their
 * `RUN_NOTICE_KINDS`), declared here, where the notifications know the core's kinds.
 */
export const RUN_NOTICE_KIND = {
  waiting: "run.waiting",
  succeeded: "run.succeeded",
  failed: "run.failed",
  interrupted: "run.interrupted",
} as const

/** The notice kind of the limit of Claude being reached, and the key of its one notification. */
export const QUOTA_REACHED_KIND = "quota.reached"
export const QUOTA_REACHED_KEY = "quota"

/**
 * The notice kinds of the core itself, source `core`: those of its sessions and of its runs. A
 * notification of the core names one of these.
 */
export const CORE_NOTICE_KINDS: ReadonlyArray<NoticeKind> = [
  {
    kind: sessionNoticeKind("waiting"),
    label: NotificationsMessages.text("sessionWaitingLabel"),
    help: NotificationsMessages.text("sessionWaitingHelp"),
    level: "attention",
  },
  {
    kind: sessionNoticeKind("finished"),
    label: NotificationsMessages.text("sessionFinishedLabel"),
    help: NotificationsMessages.text("sessionFinishedHelp"),
    level: "success",
  },
  {
    kind: sessionNoticeKind("failed"),
    label: NotificationsMessages.text("sessionFailedLabel"),
    help: NotificationsMessages.text("sessionFailedHelp"),
    level: "error",
  },
  {
    kind: sessionNoticeKind("overslept"),
    label: NotificationsMessages.text("sessionOversleptLabel"),
    help: NotificationsMessages.text("sessionOversleptHelp"),
    level: "attention",
  },
  {
    kind: RUN_NOTICE_KIND.waiting,
    label: NotificationsMessages.text("runWaitingLabel"),
    help: NotificationsMessages.text("runWaitingHelp"),
    level: "attention",
  },
  {
    kind: RUN_NOTICE_KIND.succeeded,
    label: NotificationsMessages.text("runSucceededLabel"),
    help: NotificationsMessages.text("runSucceededHelp"),
    level: "success",
  },
  {
    kind: RUN_NOTICE_KIND.failed,
    label: NotificationsMessages.text("runFailedLabel"),
    help: NotificationsMessages.text("runFailedHelp"),
    level: "error",
  },
  {
    kind: RUN_NOTICE_KIND.interrupted,
    label: NotificationsMessages.text("runInterruptedLabel"),
    help: NotificationsMessages.text("runInterruptedHelp"),
    level: "attention",
  },
  {
    kind: QUOTA_REACHED_KIND,
    label: NotificationsMessages.text("quotaReachedLabel"),
    help: NotificationsMessages.text("quotaReachedHelp"),
    level: "info",
  },
  {
    kind: "automation.changed",
    label: TriggersMessages.text("notice.changedLabel"),
    help: TriggersMessages.text("notice.changedHelp"),
    level: "attention",
  },
  {
    kind: "automation.dryRuns",
    label: TriggersMessages.text("notice.dryRunsLabel"),
    help: TriggersMessages.text("notice.dryRunsHelp"),
    level: "attention",
  },
  {
    kind: "automation.fellBack",
    label: TriggersMessages.text("notice.fellBackLabel"),
    help: TriggersMessages.text("notice.fellBackHelp"),
    level: "attention",
  },
]
