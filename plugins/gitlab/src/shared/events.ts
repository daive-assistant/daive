import type { NotificationLevel } from "@daive/sdk/contracts"
import { event, field } from "@daive/sdk/plugin"
import { GitLabMessages as M } from "../messages.ts"
import { PIPELINE_STATUSES } from "./model.ts"

/** The statuses of a head pipeline that finished. */
export const FINISHED_PIPELINE_STATUSES = ["success", "failed", "canceled"] as const

/** A notice the messages name (`notice.<name>` and `notice.<name>.help`). */
type NoticeName = Parameters<typeof M.text>[0] extends infer K
  ? K extends `notice.${infer N}.help`
    ? N
    : never
  : never

/** The notice of the event `name`, at `level`: its name and line in Settings › Notifications. */
const told = (name: NoticeName, level: NotificationLevel) => ({
  level,
  label: M.text(`notice.${name}`),
  help: M.text(`notice.${name}.help`),
})

/**
 * What happens to a merge request, as the plugin records it (`gitlab.merge_request.<name>`):
 * states only, never text, since the journal may show on a locked screen. Each tells the person
 * with a notice of its own name, but `pipelineFinished`, already told by `pipelineFailed` and
 * `pipelinePassed`.
 */
export const EVENTS = {
  merge_request: {
    ready: event({
      label: M.text("event.ready"),
      description: "One of my merge requests became ready to merge.",
      notice: told("ready", "success"),
    }),
    pipelineFailed: event({
      label: M.text("event.pipelineFailed"),
      description: "The head pipeline of one of my merge requests failed.",
      fields: { pipeline: field.choice(PIPELINE_STATUSES) },
      notice: told("pipelineFailed", "error"),
    }),
    pipelinePassed: event({
      label: M.text("event.pipelinePassed"),
      description: "The head pipeline of one of my merge requests passed after a failure.",
      fields: { pipeline: field.choice(PIPELINE_STATUSES) },
      notice: told("pipelinePassed", "success"),
    }),
    pipelineFinished: event({
      label: M.text("event.pipelineFinished"),
      description:
        "The head pipeline of one of my merge requests, or of one I review, finished: it passed, failed or was canceled (the field pipeline says which). Recorded only: no notification of its own.",
      fields: { pipeline: field.choice(FINISHED_PIPELINE_STATUSES) },
    }),
    conflicts: event({
      label: M.text("event.conflicts"),
      description: "One of my merge requests started to conflict with its target branch.",
      notice: told("conflicts", "attention"),
    }),
    toReview: event({
      label: M.text("event.toReview"),
      description: "I was asked to review a merge request.",
      notice: told("toReview", "attention"),
    }),
    newThreads: event({
      label: M.text("event.newThreads"),
      description: "A reviewer opened threads on one of my merge requests.",
      fields: { count: field.number() },
      notice: told("newThreads", "attention"),
    }),
    threadReplied: event({
      label: M.text("event.threadReplied"),
      description:
        "Someone replied in threads of a merge request: any of mine, or one I opened or wrote in on a merge request I review.",
      fields: { discussion: field.string(), threads: field.number(), count: field.number() },
      notice: told("threadReplied", "attention"),
    }),
    commitsPushed: event({
      label: M.text("event.commitsPushed"),
      description:
        "New commits were pushed to a merge request I review, or by someone else to one of mine.",
      // GitLab does not always say how many.
      fields: { from: field.string(), to: field.string(), commits: field.optional(field.number()) },
      notice: told("commitsPushed", "info"),
    }),
    approved: event({
      label: M.text("event.approved"),
      description: "One of my merge requests was approved.",
      notice: told("approved", "success"),
    }),
    merged: event({
      label: M.text("event.merged"),
      description: "A merge request I followed was merged.",
      notice: told("merged", "success"),
    }),
    closed: event({
      label: M.text("event.closed"),
      description: "A merge request I followed was closed without being merged.",
      notice: told("closed", "info"),
    }),
  },
}

/** The name of an event about a merge request (`pipelineFailed`). */
export type EventName = keyof typeof EVENTS.merge_request
