import {
  SESSION_TASK_LIMITS,
  SessionEntry,
  SessionEvent,
  type SessionTaskThread,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * The thread of a subagent as one reader was sent it, and what to send it next. Pure: the server
 * reads the whole thread again each time, and sends only from the first entry that changed.
 */

/** What a reader holds: the entries it was sent, from the absolute index `earlier` on. */
export interface SentThread {
  readonly earlier: number
  readonly entries: ReadonlyArray<SessionEntry>
  /** What tells two events apart, one per entry. */
  readonly keys: ReadonlyArray<string>
}

const encode = Schema.encodeSync(SessionEvent)

/** What tells an event apart from another: its encoded form. */
export const eventKeyOf = (event: SessionEvent): string => JSON.stringify(encode(event))

/**
 * What to send a reader that holds `sent` (`null`: nothing yet) once the thread reads `read`: the
 * whole window of the last `limit` entries the first time, then from the first absolute index that
 * changed; `null` when nothing did. Entries are numbered by their absolute index (`seq` = index + 1)
 * and `rebuilt`: `at` is when Daive first sent them.
 */
export const nextThread = (
  sent: SentThread | null,
  read: ReadonlyArray<SessionEvent>,
  now: number,
  limit: number = SESSION_TASK_LIMITS.thread,
): { readonly thread: SessionTaskThread | null; readonly sent: SentThread } => {
  const earlier = Math.max(0, read.length - limit)
  const window = read.slice(earlier)
  const keys = window.map(eventKeyOf)
  const entryAt = (index: number) =>
    new SessionEntry({ seq: index + 1, at: now, event: read[index] as SessionEvent, rebuilt: true })

  if (sent === null) {
    const entries = window.map((_, at) => entryAt(earlier + at))
    return { thread: { from: earlier, earlier, entries }, sent: { earlier, entries, keys } }
  }

  // The first absolute index where what was sent and what is read part.
  const sentEnd = sent.earlier + sent.keys.length
  // What starts before what was sent was never sent: all of it goes.
  let differs = earlier < sent.earlier ? earlier : Math.min(read.length, sentEnd)
  for (let index = Math.max(earlier, sent.earlier); index < differs; index++) {
    if (keys[index - earlier] !== sent.keys[index - sent.earlier]) {
      differs = index
      break
    }
  }
  if (differs === sentEnd && read.length === sentEnd && earlier === sent.earlier) {
    return { thread: null, sent }
  }
  const from = Math.max(differs, earlier)
  const kept = sent.entries.slice(
    Math.max(0, earlier - sent.earlier),
    Math.max(0, from - sent.earlier),
  )
  const fresh = window.slice(from - earlier).map((_, at) => entryAt(from + at))
  return {
    thread: { from, earlier, entries: fresh },
    sent: { earlier, entries: [...kept, ...fresh], keys },
  }
}
