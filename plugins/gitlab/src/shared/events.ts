import type { EventDeclaration, RecordFieldType } from "@daive/sdk/contracts"
import { GitLabMessages } from "../messages.ts"
import { PIPELINE_STATUSES } from "./model.ts"

/**
 * What happens to a merge request, as the plugin records it (`gitlab.merge_request.<name>`):
 * states only, never text, since the journal may show on a locked screen.
 */
export const EVENT_NAMES = [
  "ready",
  "pipelineFailed",
  "pipelinePassed",
  "pipelineFinished",
  "conflicts",
  "toReview",
  "newThreads",
  "threadReplied",
  "commitsPushed",
  "approved",
  "merged",
  "closed",
] as const
export type EventName = (typeof EVENT_NAMES)[number]

/** The statuses of a head pipeline that finished. */
export const FINISHED_PIPELINE_STATUSES = ["success", "failed", "canceled"] as const

/**
 * The events that tell nobody: recorded for what reacts to them, with no notice kind of their
 * own. A finished pipeline is already told by `pipelineFailed` and `pipelinePassed`.
 */
const QUIET = ["pipelineFinished"] as const satisfies ReadonlyArray<EventName>

/** An event that is also told, with a notice of its own kind. */
export type NoticeName = Exclude<EventName, (typeof QUIET)[number]>

export const isNoticeName = (name: EventName): name is NoticeName =>
  !(QUIET as ReadonlyArray<EventName>).includes(name)

/** The kinds of notice the plugin sends, one per event that tells. */
export const NOTICE_NAMES: ReadonlyArray<NoticeName> = EVENT_NAMES.filter(isNoticeName)

/** The fields of each event's data. */
const FIELDS: Readonly<Record<EventName, Readonly<Record<string, RecordFieldType>>>> = {
  ready: {},
  pipelineFailed: { pipeline: { choice: [...PIPELINE_STATUSES] } },
  pipelinePassed: { pipeline: { choice: [...PIPELINE_STATUSES] } },
  pipelineFinished: { pipeline: { choice: [...FINISHED_PIPELINE_STATUSES] } },
  conflicts: {},
  toReview: {},
  newThreads: { count: "number" },
  threadReplied: { discussion: "string", threads: "number", count: "number" },
  commitsPushed: { from: "string", to: "string", commits: "number" },
  approved: {},
  merged: {},
  closed: {},
}

/** The fields an event may leave out: GitLab does not always say them. */
const OPTIONAL: Readonly<Partial<Record<EventName, ReadonlyArray<string>>>> = {
  commitsPushed: ["commits"],
}

/** In English, for whoever reads the kinds of event. */
const DESCRIPTIONS: Readonly<Record<EventName, string>> = {
  ready: "One of my merge requests became ready to merge.",
  pipelineFailed: "The head pipeline of one of my merge requests failed.",
  pipelinePassed: "The head pipeline of one of my merge requests passed after a failure.",
  pipelineFinished:
    "The head pipeline of one of my merge requests, or of one I review, finished: it passed, failed or was canceled (the field pipeline says which). Recorded only: no notification of its own.",
  conflicts: "One of my merge requests started to conflict with its target branch.",
  toReview: "I was asked to review a merge request.",
  newThreads: "A reviewer opened threads on one of my merge requests.",
  threadReplied:
    "Someone replied in threads of a merge request: any of mine, or one I opened or wrote in on a merge request I review.",
  commitsPushed:
    "New commits were pushed to a merge request I review, or by someone else to one of mine.",
  approved: "One of my merge requests was approved.",
  merged: "A merge request I followed was merged.",
  closed: "A merge request I followed was closed without being merged.",
}

/** The local name of an event (`merge_request.pipelineFailed`), as the plugin declares it. */
export const eventNameOf = (name: EventName): string => `merge_request.${name}`

/** The kinds of event the plugin records, each about a merge request of its store. */
export const EVENTS: ReadonlyArray<EventDeclaration> = EVENT_NAMES.map((name) => {
  const fields = FIELDS[name]
  const optional = OPTIONAL[name] ?? []
  const required = Object.keys(fields).filter((field) => !optional.includes(field))
  return {
    name: eventNameOf(name),
    label: GitLabMessages.text(`event.${name}`),
    description: DESCRIPTIONS[name],
    fields,
    ...(required.length === 0 ? {} : { required }),
    entity: "merge_request",
  }
})
