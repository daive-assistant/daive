import { CLOSED_TYPES, type DriftField, type EventName, type Issue } from "../../shared/index.ts"

/**
 * What a read of the copy tells: the events to record and, for some, the notice to send. Pure: the
 * effects (the journal, the notifications) are `application/notices.ts`'s. Only references and
 * states leave an issue here, never a title or a text.
 */

/** One thing that happened to an issue, as the plugin records it. */
export interface News {
  /** The event it is. */
  readonly name: EventName
  /** The issue it happened to, as it is now. */
  readonly issue: Issue
  /** What names the occurrence in the journal: the same name and key are recorded once. */
  readonly key: string
  /** Its data, as its event declares it. */
  readonly data: Readonly<Record<string, unknown>>
  /** What replaces an older notice about the same thing. */
  readonly noticeKey: string
}

/** The events that tell me, in the order they are told when a read has more than it may say. */
export const TELLING: ReadonlyArray<EventName> = [
  "changedUnderWork",
  "mentioned",
  "assigned",
  "unblocked",
  "commented",
]

/** How many notices one read tells before it says how many it did not. */
export const NOTICES_AT_MOST = 5

/** Whether the event `name` tells me. */
export const tells = (name: EventName): boolean => TELLING.includes(name)

const isClosedType = (type: Issue["state"]["type"]) => CLOSED_TYPES.includes(type)

/**
 * What a change of an issue says (`before`: how the copy held it, `null` when it is new to the
 * copy). `updatedAtOf` gives the last change of an issue read in the same pass: the blocker that
 * closed, which Linear does not tell its blocked issue.
 */
export const changeNews = (
  before: Issue | null,
  after: Issue,
  updatedAtOf: (id: string) => string | null,
): ReadonlyArray<News> => {
  const news: Array<News> = []
  const about = (name: EventName, key: string, data: Readonly<Record<string, unknown>> = {}) =>
    news.push({ name, issue: after, key, data, noticeKey: `${after.id}:${name}` })

  if (before !== null && before.state.id !== after.state.id) {
    const key = `${after.id}:${after.state.id}:${after.updatedAt}`
    about("stateChanged", key, { from: before.state.type, to: after.state.type })
    if (before.state.type !== after.state.type) {
      if (after.state.type === "completed") about("completed", key)
      if (after.state.type === "canceled") about("canceled", key)
    }
  }
  if (after.mine && !isClosedType(after.state.type) && before?.mine !== true) {
    about("assigned", `${after.id}:assigned:${after.updatedAt}`)
  }
  if (before !== null && after.mine && !isClosedType(after.state.type)) {
    const wasBlocked = before.blockers.some((one) => !isClosedType(one.stateType))
    const stillBlocked = after.blockers.some((one) => !isClosedType(one.stateType))
    if (wasBlocked && !stillBlocked) {
      const closed = before.blockers
        .filter((one) => !isClosedType(one.stateType))
        .map((one) => updatedAtOf(one.id))
        .filter((one): one is string => one !== null)
        .toSorted()
        .at(-1)
      about("unblocked", `${after.id}:unblocked:${closed ?? after.updatedAt}`)
    }
  }
  return news
}

/** What changed under an agent: the fields that moved. */
export const driftNews = (after: Issue, fields: ReadonlyArray<DriftField>): News => ({
  name: "changedUnderWork",
  issue: after,
  key: `${after.id}:drift:${after.updatedAt}`,
  data: { fields },
  noticeKey: `${after.id}:changedUnderWork`,
})

/** A notification of Linear, as the plugin reads it. */
export interface LinearNotification {
  readonly id: string
  readonly type: string
  readonly createdAt: string
  readonly issue?: { readonly id: string } | undefined
}

/** What each type of Linear's notifications is, among the events. */
const NOTIFICATION_EVENTS: Readonly<Record<string, EventName>> = {
  issueMention: "mentioned",
  issueCommentMention: "mentioned",
  issueNewComment: "commented",
  issueCommentReply: "commented",
}

/**
 * What Linear's own notifications say, those made after `since` (epoch milliseconds) about an issue
 * the copy holds (`issueOf`). Their key is the notification's id: read again by the next pass, one
 * is recorded once.
 */
export const notificationNews = (
  notifications: ReadonlyArray<LinearNotification>,
  since: number,
  issueOf: (id: string) => Issue | null,
): ReadonlyArray<News> =>
  notifications.flatMap((one) => {
    const name = NOTIFICATION_EVENTS[one.type]
    const created = Date.parse(one.createdAt)
    if (
      name === undefined ||
      one.issue === undefined ||
      Number.isNaN(created) ||
      created <= since
    ) {
      return []
    }
    const issue = issueOf(one.issue.id)
    return issue === null ? [] : [{ name, issue, key: one.id, data: {}, noticeKey: one.id }]
  })

/**
 * The notices of a read: at most `NOTICES_AT_MOST` of `told`, those of the events that matter most
 * first, and how many issues the rest is about, which one more notice says. Pure.
 */
export const capped = (
  told: ReadonlyArray<News>,
): { readonly now: ReadonlyArray<News>; readonly more: number } => {
  const ordered = told.toSorted((a, b) => TELLING.indexOf(a.name) - TELLING.indexOf(b.name))
  const now = ordered.slice(0, NOTICES_AT_MOST)
  const rest = ordered.slice(NOTICES_AT_MOST)
  return { now, more: new Set(rest.map((one) => one.issue.id)).size }
}
