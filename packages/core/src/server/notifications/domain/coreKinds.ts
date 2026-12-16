import { type NoticeKind, NotificationsMessages } from "@daive/sdk/contracts"

/** What a notice about a session says: it waits for the person, its turn ended, or it failed. */
export type SessionNoticeOf = "waiting" | "finished" | "failed"

/** The kind of the core's notice about a session: `session.waiting`, `session.finished`… */
export const sessionNoticeKind = (of: SessionNoticeOf): string => `session.${of}`

/** The key of the notices about the session `id`: one per session, its latest state. */
export const sessionNoticeKey = (id: string): string => `session:${id}`

/**
 * The notice kinds of the core itself, source `core`: those of its sessions. A notification of the
 * core names one of these.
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
]
