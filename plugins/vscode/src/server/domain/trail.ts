import type { SessionEdit } from "@daive/sdk/contracts"

/**
 * The trail a window of VS Code is sent: the edits Claude made in a session of its folder, cut
 * into `Trail` messages that each weigh `TRAIL_MESSAGE_MAX` bytes at most. Pure.
 */

/** The most a `Trail` message weighs, as its line on the socket. */
export const TRAIL_MESSAGE_MAX = 512 * 1024

/** A `Trail` message, as `ToEditor` says it. */
export interface TrailMessage {
  readonly _tag: "Trail"
  readonly session: string
  readonly title: string
  readonly reset: boolean
  readonly edits: ReadonlyArray<SessionEdit>
}

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), "utf8")

/**
 * The messages that carry `edits` of `session`, in order, each `max` bytes at most with its line's
 * end. `reset` is on the first only, and that one is sent even with no edit: the window forgets
 * what it had of the session before. An edit too heavy for a message on its own is left out: its
 * lines are then not marked, which is silent rather than wrong.
 */
export const trailMessagesOf = (
  session: string,
  title: string,
  edits: ReadonlyArray<SessionEdit>,
  reset: boolean,
  max: number = TRAIL_MESSAGE_MAX,
): ReadonlyArray<TrailMessage> => {
  // The envelope at its heaviest (`false` is longer than `true`), and its line's end.
  const envelope = bytesOf({ _tag: "Trail", session, title, reset: false, edits: [] }) + 1
  const messages: Array<TrailMessage> = []
  let batch: Array<SessionEdit> = []
  let size = envelope
  const flush = () => {
    if (batch.length === 0) return
    messages.push({ _tag: "Trail", session, title, reset: false, edits: batch })
    batch = []
    size = envelope
  }
  for (const edit of edits) {
    const weight = bytesOf(edit)
    if (envelope + weight > max) continue
    // A comma between two edits.
    const added = batch.length === 0 ? weight : weight + 1
    if (size + added > max) flush()
    size += batch.length === 0 ? weight : weight + 1
    batch.push(edit)
  }
  flush()
  if (!reset) return messages
  const [first, ...rest] = messages
  return [{ _tag: "Trail", session, title, reset: true, edits: first?.edits ?? [] }, ...rest]
}
