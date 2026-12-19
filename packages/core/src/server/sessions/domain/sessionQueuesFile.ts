import { type QueuedMessage, SendWhen } from "@daive/sdk/contracts"
import { Schema } from "effect"

export const SESSION_QUEUES_FILE_NAME = "session-queues.json"
export const SESSION_QUEUES_FILE_VERSION = 1

/** A message as `session-queues.json` keeps it: who sent it is always written. */
export const SavedMessage = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  by: Schema.Literals(["me", "plugin"]),
  /** When it was queued, epoch milliseconds. */
  at: Schema.Number,
  /** It leaves when something happens ("Send when…"); absent: in its turn. */
  when: Schema.optionalKey(SendWhen),
})
export type SavedMessage = typeof SavedMessage.Type

/**
 * What a session queued: its messages in order, and whether they wait for my word (`kept`: after a
 * restart, or a failed turn), nothing leaving until I say so.
 */
export const SavedQueue = Schema.Struct({
  kept: Schema.Boolean,
  messages: Schema.Array(SavedMessage),
})
export type SavedQueue = typeof SavedQueue.Type

/**
 * `session-queues.json`: what the sessions I hold queued, by session, apart from `sessions.json`,
 * which holds no word of mine. The person's alone (`0600`). A message that holds a known secret is
 * never written: it lives in memory, and a restart loses it.
 */
export const SessionQueuesFile = Schema.Struct({
  version: Schema.Literal(SESSION_QUEUES_FILE_VERSION),
  queues: Schema.Record(Schema.String, SavedQueue),
})
export type SessionQueuesFile = typeof SessionQueuesFile.Type

export const SESSION_QUEUES_FILE_SPEC = {
  schema: SessionQueuesFile,
  version: SESSION_QUEUES_FILE_VERSION,
  empty: { version: SESSION_QUEUES_FILE_VERSION, queues: {} },
  mode: 0o600,
} as const

/** A session's queue as the server holds it, for the file. */
export interface HeldQueue {
  readonly session: string
  /** The run it belongs to: a run's session keeps nothing, its kind decides what comes next. */
  readonly run: string | null
  readonly kept: boolean
  readonly messages: ReadonlyArray<QueuedMessage>
}

/**
 * What `session-queues.json` holds of `queues`: the sessions of no run that queued something,
 * without the messages `scrub` changes (they hold a known secret). Pure.
 */
export const savedQueuesOf = (
  queues: ReadonlyArray<HeldQueue>,
  scrub: (text: string) => string,
): SessionQueuesFile => {
  const saved: Record<string, SavedQueue> = {}
  for (const queue of queues) {
    if (queue.run !== null) continue
    const messages = queue.messages.flatMap(
      (message): ReadonlyArray<SavedMessage> =>
        scrub(message.text) === message.text
          ? [
              {
                id: message.id,
                text: message.text,
                by: message.by ?? "me",
                at: message.at,
                ...(message.when === undefined ? {} : { when: message.when }),
              },
            ]
          : [],
    )
    if (messages.length > 0) saved[queue.session] = { kept: queue.kept, messages }
  }
  return { version: SESSION_QUEUES_FILE_VERSION, queues: saved }
}

/** The messages of `saved` as a session holds them again: mine without `by`, as when I sent them. */
export const queuedOf = (saved: SavedQueue): ReadonlyArray<QueuedMessage> =>
  saved.messages.map(({ id, text, by, at, when }) => ({
    id,
    text,
    at,
    ...(by === "plugin" ? { by } : {}),
    ...(when === undefined ? {} : { when }),
  }))
