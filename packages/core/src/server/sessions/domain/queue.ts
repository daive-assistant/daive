import type { QueuedMessage } from "@daive/sdk/contracts"

/**
 * The messages sent while a turn is under way (`Session.queued`): Claude reads them, in order,
 * once that turn ended. Pure; the queue lives in memory only, and a restart empties it.
 */
export type Queue = ReadonlyArray<QueuedMessage>

/** `queue` with `message` at its end. */
export const enqueue = (queue: Queue, message: QueuedMessage): Queue => [...queue, message]

/** The message to send now, and the queue left; `null` when nothing waits. */
export const next = (
  queue: Queue,
): { readonly message: QueuedMessage; readonly rest: Queue } | null => {
  const [message, ...rest] = queue
  return message === undefined ? null : { message, rest }
}

/**
 * `queue` with the message `id` written `text` instead, moved to the end: sent again, it goes
 * back to the end of the queue. `null` when it is no longer queued (sent meanwhile, or removed
 * from another tab).
 */
export const edit = (queue: Queue, id: string, text: string, at: number): Queue | null => {
  const found = queue.find((message) => message.id === id)
  if (found === undefined) return null
  return [...queue.filter((message) => message.id !== id), { ...found, text, at }]
}

/** `queue` without the message `id`; `null` when it is no longer queued. */
export const remove = (queue: Queue, id: string): Queue | null =>
  queue.some((message) => message.id === id) ? queue.filter((message) => message.id !== id) : null
