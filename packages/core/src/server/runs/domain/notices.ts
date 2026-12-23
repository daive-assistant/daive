import {
  endsAtFirstMessage,
  NewNotification,
  type Run,
  RunMessages,
  type RunStatus,
  SESSION_KIND,
} from "@daive/sdk/contracts"

export { SESSION_KIND }

/** The notice kind of a status a run enters, when it has one. */
const NOTICE_OF: Partial<
  Record<RunStatus, { kind: string; level: "attention" | "success" | "error" }>
> = {
  waiting: { kind: "run.waiting", level: "attention" },
  succeeded: { kind: "run.succeeded", level: "success" },
  failed: { kind: "run.failed", level: "error" },
  interrupted: { kind: "run.interrupted", level: "attention" },
}

/** The kinds of the notices a run sends, by the status it enters: the core declares each. */
export const RUN_NOTICE_KINDS: ReadonlyArray<string> = Object.values(NOTICE_OF).map(
  (notice) => notice.kind,
)

const NOTICE_TITLE = {
  waiting: "noticeWaiting",
  succeeded: "noticeSucceeded",
  failed: "noticeFailed",
  interrupted: "noticeInterrupted",
} as const

/** The key of the notices about the run `id`: one per run, its latest state. */
export const runNoticeKey = (id: string): string => `run:${id}`

/**
 * The notification of `run` entering its status: the action's label and the targets' labels only.
 * A run that only opened a session and succeeded says nothing: I am on the session it opened,
 * which notifies on its own when it waits or ends. Nor does one that led me to a page of Daive
 * (`Run.page`) and succeeded: I am on that page. A run that waits on nothing of mine (a kind's
 * waits `forMe: false`) says nothing either, nor does a run I paused, nor a child run: its parent
 * speaks for it. A run launched from a session leads to that session, where its card is; its end
 * says nothing while that session owes it (`tell`): Claude reads it there, and `RunReports` sends
 * `endNoticeOf` itself when nobody will be woken. A dry run a rule launched on its own ends in
 * silence. A run of a quiet rule, or that a rule that starts at a time launched alone, tells me only
 * that it failed or waits for me (`endsInSilence`): an hourly one would tell me 24 times a day that
 * it went well.
 */
export const noticeOf = (run: Run): NewNotification | null => {
  if (run.parent !== null) return null
  if (endsInSilence(run) && run.status !== "failed" && !run.waitingForMe) return null
  // A dry run a rule launched on its own ends in silence: its rule's page shows it, and tells me
  // once its dry runs wait for me. A dry run I launch tells me it ended: I wait for it.
  if (
    run.grant.shadow &&
    run.launchedBy._tag === "Rule" &&
    run.launchedBy.released !== true &&
    (run.status === "succeeded" || run.status === "failed")
  ) {
    return null
  }
  if (
    run.launchedBy._tag === "Session" &&
    run.tell !== null &&
    (run.status === "succeeded" || run.status === "failed")
  ) {
    return null
  }
  return statusNoticeOf(run)
}

/**
 * Whether `run` says nothing once it ends well: a quiet rule launched it (`LaunchedBy.Rule.quiet`),
 * alone or on my go-ahead; or a rule that starts at a time launched it alone, of one of its due
 * times (`LaunchedBy.Rule.scheduled`), a firing I did not release, nobody I am behind it.
 */
export const endsInSilence = (run: Run): boolean =>
  run.launchedBy._tag === "Rule" &&
  (run.launchedBy.quiet === true ||
    (run.launchedBy.scheduled === true &&
      run.launchedBy.released !== true &&
      run.grant.behind !== "me"))

/**
 * The notice of the end of `run`, launched from a session whose letter will not leave alone
 * (stopped, failed, interrupted or closed, or `tell: "next"`): its notice, as if nobody owed it,
 * under the same key (`runNoticeKey`). `null` when its end has none.
 */
export const endNoticeOf = (run: Run): NewNotification | null =>
  run.parent !== null ? null : statusNoticeOf(run)

/** Where a notice about `run` leads: the session it was launched from, else its page. */
const hrefOf = (run: Run): string =>
  run.launchedBy._tag === "Session"
    ? `/sessions/${run.launchedBy.session}?run=${encodeURIComponent(run.id)}`
    : `/runs/${run.id}`

/** The notice of `run` entering its status, whoever owes it. */
const statusNoticeOf = (run: Run): NewNotification | null => {
  if (run.status === "succeeded" && endsAtFirstMessage(run)) return null
  if (run.status === "succeeded" && run.page !== null) return null
  if (run.status === "waiting" && !run.waitingForMe) return null
  // My own pause is not news.
  if (run.status === "interrupted" && run.paused) return null
  // A queued run says nothing, unless it waits for my go-ahead: it waits for me as any other.
  const status = run.status === "queued" && run.waitingForMe ? "waiting" : run.status
  const notice = NOTICE_OF[status]
  // A run that gave an output says so; the output itself is never in a notification.
  const title =
    status === "succeeded" && run.outputForm !== null
      ? "noticeOutput"
      : NOTICE_TITLE[status as keyof typeof NOTICE_TITLE]
  if (notice === undefined || title === undefined) return null
  const targets = Object.values(run.targets)
    .flat()
    .map((ref) => ref.label)
    .join(", ")
  return new NewNotification({
    kind: notice.kind,
    title: RunMessages.text(title, { action: run.label, targets }),
    level: notice.level,
    href: hrefOf(run),
    key: runNoticeKey(run.id),
  })
}

/**
 * Whether `after` may have a notice that `before` had not: it entered its status, or it waits and
 * now waits for me (a kind added a wait for me to a run that waited on nothing of mine; a queued
 * run's plan changed and waits for my go-ahead).
 */
export const entersNotice = (before: Run | undefined, after: Run): boolean =>
  before?.status !== after.status ||
  ((after.status === "waiting" || after.status === "queued") &&
    after.waitingForMe &&
    before?.waitingForMe !== true)
