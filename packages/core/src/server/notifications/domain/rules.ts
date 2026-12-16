import {
  isLiteral,
  type NewNotification,
  NOTIFICATIONS_KEPT,
  Notification,
  type Text,
  type TextParam,
} from "@daive/sdk/contracts"

/**
 * The notifications kept once `added` is: first, the one before it of the same source and key
 * gone (the latest state of a thing, not its history), the oldest beyond the cap gone.
 */
export const withNotification = (
  before: ReadonlyArray<Notification>,
  added: Notification,
): ReadonlyArray<Notification> =>
  [
    added,
    ...before.filter(
      (other) => added.key === null || other.source !== added.source || other.key !== added.key,
    ),
  ].slice(0, NOTIFICATIONS_KEPT)

/** A route of the app as a page: its path, without its query or a trailing `/`. */
export const pageOf = (href: string): string => {
  const path = href.replace(/^#/, "").split(/[?#]/, 1)[0] ?? ""
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path
}

/**
 * Whether `notification` is about the page `href` the person looks at (what I look at is read at
 * once): its own `href` leads to the same page, whatever the query (`?request=…` focuses a card of
 * that page). A notification with no `href` is about no page.
 */
export const isAbout = (notification: Notification, href: string): boolean =>
  notification.href !== null && pageOf(notification.href) === pageOf(href)

/**
 * A condition a notification may be about: a thing of `source`, named by `key`. With `kind`, only
 * its notifications of that kind: a thing whose latest state replaced them (a session that
 * finished since it waited) is told of what came next, which is another condition.
 */
export interface Condition {
  readonly source: string
  readonly key: string
  readonly kind?: string | undefined
}

const conditionKey = (condition: Condition) =>
  `${condition.source}\u0000${condition.key}\u0000${condition.kind ?? ""}`

/** The conditions of `before` that no longer hold in `after`. */
export const endedConditions = (
  before: ReadonlyArray<Condition>,
  after: ReadonlyArray<Condition>,
): ReadonlyArray<Condition> => {
  const holding = new Set(after.map(conditionKey))
  return before.filter((condition) => !holding.has(conditionKey(condition)))
}

/**
 * The notifications once `ended` stopped holding at `at` (unread ends with its condition): those
 * about it (of its kind, when it names one), sent before, are read. One sent after is about what
 * came next, and stays unread.
 */
export const withConditionEnded = (
  notifications: ReadonlyArray<Notification>,
  ended: Condition,
  at: number,
): ReadonlyArray<Notification> =>
  notifications.map((notification) =>
    notification.readAt === null &&
    notification.source === ended.source &&
    notification.key === ended.key &&
    (ended.kind === undefined || notification.kind === ended.kind) &&
    notification.at <= at
      ? new Notification({ ...notification, readAt: at })
      : notification,
  )

type Scrub = (text: string) => string

const scrubParam = (param: TextParam, scrub: Scrub): TextParam =>
  typeof param === "string"
    ? scrub(param)
    : typeof param === "number"
      ? param
      : scrubbedText(param, scrub)

/** `text` with its literal, or every text among its params, through `scrub`. */
export const scrubbedText = (text: Text, scrub: Scrub): Text => {
  if (isLiteral(text)) return { literal: scrub(text.literal) }
  if (text.params === undefined) return text
  return {
    key: text.key,
    params: Object.fromEntries(
      Object.entries(text.params).map(([name, param]) => [name, scrubParam(param, scrub)]),
    ),
  }
}

/** Every string of `value`, however deep, through `scrub`; the rest as it is. */
export const scrubbedData = (value: unknown, scrub: Scrub): unknown => {
  if (typeof value === "string") return scrub(value)
  if (Array.isArray(value)) return value.map((one) => scrubbedData(one, scrub))
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, scrubbedData(one, scrub)]),
    )
  }
  return value
}

/**
 * The notification `added` as it may be kept, written to disk and shown: every text it carries
 * (its title, its body, its route, its key, its data) through `scrub`, so that no secret reaches
 * it. Its kind and what it is about are references, kept as they are.
 */
export const scrubbedNotification = (
  added: NewNotification,
  scrub: Scrub,
): {
  readonly title: Text
  readonly body: Text | null
  readonly href: string | null
  readonly key: string | null
  readonly data?: unknown
} => ({
  title: scrubbedText(added.title, scrub),
  body: added.body === undefined ? null : scrubbedText(added.body, scrub),
  href: added.href === undefined ? null : scrub(added.href),
  key: added.key === undefined ? null : scrub(added.key),
  ...(added.data === undefined ? {} : { data: scrubbedData(added.data, scrub) }),
})
