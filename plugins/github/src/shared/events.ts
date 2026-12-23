import type { NotificationLevel } from "@daive/sdk/contracts"
import { event, field } from "@daive/sdk/plugin"
import { GitHubMessages as M } from "../messages.ts"

/** What the checks that count say once they are over. */
export const FINISHED_CHECKS = ["success", "failed"] as const

/** A notice the messages name (`notice.<name>` and `notice.<name>.help`). */
type NoticeName = Parameters<typeof M.text>[0] extends infer K
  ? K extends `notice.${infer N}.help`
    ? N
    : never
  : never

/** The notice `name`, at `level`: its name and line in Settings › Notifications. */
const told = (name: NoticeName, level: NotificationLevel) => ({
  kind: name,
  level,
  label: M.text(`notice.${name}`),
  help: M.text(`notice.${name}.help`),
})

/**
 * What happens to a pull request or an issue, as the plugin records it
 * (`github.pull_request.<name>`, `github.issue.<name>`): states only, never text, since the journal
 * may show on a locked screen. Each tells the person with a notice of its own, but
 * `checksFinished`, already told by `checksFailed` and `checksPassed`, and an issue's `changed`.
 */
export const EVENTS = {
  pull_request: {
    ready: event({
      label: M.text("event.ready"),
      description: "GitHub says that one of my pull requests can be merged now.",
      notice: told("ready", "success"),
    }),
    checksFailed: event({
      label: M.text("event.checksFailed"),
      description:
        "A check that holds one of my pull requests back failed: a required one, or any when none is required.",
      fields: { failed: field.number() },
      notice: told("checksFailed", "error"),
    }),
    checksPassed: event({
      label: M.text("event.checksPassed"),
      description: "The checks of one of my pull requests passed after a failure.",
      notice: told("checksPassed", "success"),
    }),
    checksFinished: event({
      label: M.text("event.checksFinished"),
      description:
        "The checks of one of my pull requests, or of one I review, are over: they passed or failed (the field checks says which). Recorded only: no notification of its own.",
      fields: { checks: field.choice(FINISHED_CHECKS) },
    }),
    conflicts: event({
      label: M.text("event.conflicts"),
      description: "One of my pull requests started to conflict with its target branch.",
      notice: told("conflicts", "attention"),
    }),
    toReview: event({
      label: M.text("event.toReview"),
      description: "A review of a pull request was asked of me, or of a team of mine.",
      notice: told("toReview", "attention"),
    }),
    newThreads: event({
      label: M.text("event.newThreads"),
      description: "A reviewer opened threads on one of my pull requests.",
      fields: { count: field.number() },
      notice: told("newThreads", "attention"),
    }),
    threadReplied: event({
      label: M.text("event.threadReplied"),
      description:
        "Someone replied in threads of a pull request: any of mine, or one I opened or wrote in on a pull request I review.",
      fields: { thread: field.string(), threads: field.number(), count: field.number() },
      notice: told("threadReplied", "attention"),
    }),
    commitsPushed: event({
      label: M.text("event.commitsPushed"),
      description:
        "New commits were pushed to a pull request I review, or by someone else to one of mine.",
      // A push that rewrote the branch does not say how many.
      fields: { from: field.string(), to: field.string(), commits: field.optional(field.number()) },
      notice: told("commitsPushed", "info"),
    }),
    approved: event({
      label: M.text("event.approved"),
      description: "One of my pull requests was approved.",
      notice: told("approved", "success"),
    }),
    changesRequested: event({
      label: M.text("event.changesRequested"),
      description: "A reviewer asked for changes on one of my pull requests.",
      notice: told("changesRequested", "attention"),
    }),
    merged: event({
      label: M.text("event.merged"),
      description: "A pull request I followed was merged.",
      notice: told("merged", "success"),
    }),
    closed: event({
      label: M.text("event.closed"),
      description: "A pull request I followed was closed without being merged.",
      notice: told("closed", "info"),
    }),
  },
  issue: {
    assigned: event({
      label: M.text("event.issueAssigned"),
      description: "An issue was assigned to me.",
      notice: told("issueAssigned", "attention"),
    }),
    commented: event({
      label: M.text("event.issueCommented"),
      description: "Someone commented on an issue assigned to me, or that I wrote.",
      fields: { count: field.number() },
      notice: told("issueCommented", "info"),
    }),
    closed: event({
      label: M.text("event.issueClosed"),
      description: "An issue assigned to me, or that I wrote, was closed.",
      notice: told("issueClosed", "info"),
    }),
    reopened: event({
      label: M.text("event.issueReopened"),
      description: "An issue assigned to me, or that I wrote, was opened again.",
      notice: told("issueReopened", "attention"),
    }),
    changed: event({
      label: M.text("event.issueChanged"),
      description:
        "The title, the description, the labels, the assignees or the milestone of an issue assigned to me, or that I wrote, changed. Recorded only: no notification of its own.",
    }),
  },
}

/** The name of an event about a pull request (`checksFailed`), and about an issue (`assigned`). */
export type EventName = keyof typeof EVENTS.pull_request
export type IssueEventName = keyof typeof EVENTS.issue
