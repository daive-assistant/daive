import type { MoveTo, QueuedMessage } from "@daive/sdk/contracts"

/**
 * The messages sent while a turn is under way, or while it waits for a place (`Session.queued`):
 * Claude reads them, in order, once that turn ended. Pure. What a session I hold queued is kept in
 * `session-queues.json` (`sessionQueuesFile.ts`), and waits for my word after a restart.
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
 * `queue` with the message `id` written `text` instead, at its place: it keeps when it was queued.
 * `null` when it is no longer queued (sent meanwhile, or removed from another tab).
 */
export const edit = (queue: Queue, id: string, text: string): Queue | null =>
  queue.some((message) => message.id === id)
    ? queue.map((message) => (message.id === id ? { ...message, text } : message))
    : null

/** `queue` without the message `id`; `null` when it is no longer queued. */
export const remove = (queue: Queue, id: string): Queue | null =>
  queue.some((message) => message.id === id) ? queue.filter((message) => message.id !== id) : null

/**
 * `queue` with the message `id` moved `to` its top, its end, or beside another message (`run` names
 * that message). `null` when either is no longer queued: nothing moves.
 */
export const move = (queue: Queue, id: string, to: MoveTo): Queue | null => {
  const moving = queue.find((message) => message.id === id)
  if (moving === undefined) return null
  const rest = queue.filter((message) => message.id !== id)
  switch (to._tag) {
    case "First":
      return [moving, ...rest]
    case "Last":
      return [...rest, moving]
    case "Before":
    case "After": {
      const at = rest.findIndex((message) => message.id === to.run)
      if (at === -1) return null
      const place = to._tag === "Before" ? at : at + 1
      return [...rest.slice(0, place), moving, ...rest.slice(place)]
    }
  }
}
