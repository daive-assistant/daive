import { Option, Schema } from "effect"

/** What an event `message` of Slack says, as far as the plugin reads it (pure). */

/** A message someone wrote. */
export interface Written {
  readonly _tag: "Written"
  readonly channel: string
  readonly ts: string
  /** The `ts` of the message its thread starts from; `null` when it replies to none. */
  readonly thread: string | null
  /** Who wrote the message its thread starts from, when Slack says it. */
  readonly parent: string | null
  /** A person's id, or an app's when no person wrote it. */
  readonly from: string | null
  /** The name an app wrote it under. */
  readonly as: string | null
  /** It carries an app's mark: one that writes as a person does too. */
  readonly app: boolean
  readonly direct: boolean
  readonly text: string
  readonly files: ReadonlyArray<string>
}

/** A message that now reads otherwise. */
export interface Edited {
  readonly _tag: "Edited"
  readonly channel: string
  readonly ts: string
  readonly text: string
  readonly files: ReadonlyArray<string>
}

/** A message that is no longer there. */
export interface Deleted {
  readonly _tag: "Deleted"
  readonly channel: string
  readonly ts: string
  readonly thread: string | null
  /** The replies it had are still there, under what Slack leaves in its place. */
  readonly repliesStay: boolean
}

export type Said = Written | Edited | Deleted

const Maybe = Schema.optionalKey(Schema.NullOr(Schema.String))

const body = {
  subtype: Maybe,
  user: Maybe,
  bot_id: Maybe,
  username: Maybe,
  text: Maybe,
  ts: Maybe,
  thread_ts: Maybe,
  parent_user_id: Maybe,
  files: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Struct({ name: Maybe })))),
  bot_profile: Schema.optionalKey(Schema.NullOr(Schema.Struct({ name: Maybe }))),
}
const Body = Schema.Struct(body)

const MessageEvent = Schema.Struct({
  ...body,
  type: Schema.Literal("message"),
  channel: Schema.String,
  channel_type: Maybe,
  deleted_ts: Maybe,
  /** Of an edited one: how it reads now. Of a deleted one: how it read. */
  message: Schema.optionalKey(Body),
  previous_message: Schema.optionalKey(Body),
})

const decode = Schema.decodeUnknownOption(MessageEvent)

/** The subtypes someone wrote; the others say that a channel changed (someone joined, a topic). */
const WRITTEN: ReadonlySet<string> = new Set([
  "bot_message",
  "file_share",
  "me_message",
  "thread_broadcast",
])

/** The thread of a message: one that starts its own replies to none. */
const threadOf = ({ ts, thread_ts }: typeof Body.Type): string | null =>
  thread_ts === undefined || thread_ts === ts ? null : thread_ts

const filesOf = ({ files }: typeof Body.Type): ReadonlyArray<string> =>
  (files ?? []).flatMap(({ name }) => (name ? [name] : []))

/** What the event says, or `null` when nobody wrote, edited or deleted anything by it. */
export const saidIn = (event: unknown): Said | null => {
  const read = Option.getOrNull(decode(event))
  if (read === null) return null
  const { channel, message, previous_message: before } = read

  if (read.subtype === "message_deleted") {
    const ts = read.deleted_ts ?? before?.ts
    if (!ts) return null
    const thread = before === undefined ? null : threadOf({ ...before, ts })
    return { _tag: "Deleted", channel, ts, thread, repliesStay: false }
  }
  if (read.subtype === "message_changed") {
    if (!message?.ts) return null
    const { ts } = message
    // What Slack leaves of a deleted message that has replies.
    if (message.subtype === "tombstone") {
      return { _tag: "Deleted", channel, ts, thread: threadOf(message), repliesStay: true }
    }
    return { _tag: "Edited", channel, ts, text: message.text ?? "", files: filesOf(message) }
  }
  if (!read.ts || (read.subtype && !WRITTEN.has(read.subtype))) return null
  const app = Boolean(read.bot_id) || read.subtype === "bot_message"
  return {
    _tag: "Written",
    channel,
    ts: read.ts,
    thread: threadOf(read),
    parent: read.parent_user_id ?? null,
    from: read.user || read.bot_id || null,
    as: app ? read.username || read.bot_profile?.name || null : null,
    app,
    direct:
      read.channel_type === "im" || read.channel_type === "mpim" || /^D[A-Z0-9]/.test(channel),
    text: read.text ?? "",
    files: filesOf(read),
  }
}
