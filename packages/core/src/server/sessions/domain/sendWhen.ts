import {
  type QueuedMessage,
  type SendWhen,
  type SendWhenRequest,
  SLEEP_LIMITS,
  type Wake,
} from "@daive/sdk/contracts"
import { cursorBefore, OVERSLEPT_MS } from "./sleep.ts"

/**
 * "Send when…": a message of mine that waits in the queue for something to happen. Pure, as
 * `sleep.ts`. It leaves when its event comes, or at its deadline when I said so; otherwise (or a
 * day late, Daive off) it expires and waits for me.
 */

/** Whether `deadline` can be kept from `now`: ahead, and at most `SLEEP_LIMITS.maxMinutes` away. */
export const sendWhenDeadlineOk = (deadline: number, now: number): boolean =>
  Number.isFinite(deadline) && deadline > now && deadline - now <= SLEEP_LIMITS.maxMinutes * 60_000

/** The condition a message queued at `at` keeps: the events from then on count. */
export const sendWhenOf = (request: SendWhenRequest, at: number): SendWhen => ({
  until: request.until,
  about: request.until === null ? null : request.about,
  deadline: request.deadline,
  atDeadline: request.atDeadline,
  from: cursorBefore(at + 1),
  expired: false,
})

/**
 * What `cause` does to a message waiting on `when`: it leaves (`send`), it waits for me
 * (`expire`), or nothing (it expired already). Its event sends it; its deadline sends it only
 * when I said so, or when it waited for no event, and never more than a day late.
 */
export const releaseOf = (when: SendWhen, cause: Wake): "send" | "expire" | null => {
  if (when.expired) return null
  switch (cause._tag) {
    case "Event":
    case "Me":
      return "send"
    case "Deadline":
      if (cause.lateMs > OVERSLEPT_MS) return "expire"
      return when.until === null || when.atDeadline === "send" ? "send" : "expire"
  }
}

/** The messages of `queue` that wait for an event and may still leave on one: not expired. */
export const listeningMessages = (
  queue: ReadonlyArray<QueuedMessage>,
): ReadonlyArray<QueuedMessage & { readonly when: SendWhen }> =>
  queue.flatMap((message) =>
    message.when !== undefined && !message.when.expired ? [{ ...message, when: message.when }] : [],
  )
