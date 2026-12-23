import { Option, Schema } from "effect"
import type { ChannelRow } from "../../shared/index.ts"

/** What Slack answers, as far as the plugin reads it. */

/** Every answer of the Web API: an HTTP 200 may be a refusal. */
export const Envelope = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.optionalKey(Schema.String),
})

/** Where the next page of a list starts; empty or absent on the last one. */
export const NextPage = Schema.Struct({
  response_metadata: Schema.optionalKey(
    Schema.Struct({ next_cursor: Schema.optionalKey(Schema.String) }),
  ),
})

/** `auth.test`. */
export const AuthAnswer = Schema.Struct({
  url: Schema.String,
  team: Schema.String,
  user: Schema.String,
  team_id: Schema.String,
  user_id: Schema.String,
})

const Channel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  is_private: Schema.optionalKey(Schema.Boolean),
  is_ext_shared: Schema.optionalKey(Schema.Boolean),
})

/** `users.conversations`: the channels I am in. */
export const ChannelsAnswer = Schema.Struct({ channels: Schema.Array(Channel) })

/** `apps.connections.open`: the address of a connection, which holds the ticket that opens it. */
export const OpenAnswer = Schema.Struct({ url: Schema.String })

const Name = Schema.optionalKey(Schema.NullOr(Schema.String))

/** `users.info`, its names alone. */
export const UserAnswer = Schema.Struct({
  user: Schema.Struct({
    id: Schema.String,
    name: Name,
    real_name: Name,
    profile: Schema.optionalKey(Schema.Struct({ display_name: Name })),
  }),
})

/** The name Slack shows for someone. */
export const nameOf = ({ user }: typeof UserAnswer.Type): string =>
  user.profile?.display_name || user.real_name || user.name || user.id

/** `conversations.history` and `conversations.replies`: messages, left as they came. */
export const MessagesAnswer = Schema.Struct({ messages: Schema.Array(Schema.Unknown) })

/** `chat.postMessage`: the message as Slack keeps it, left as it came. */
export const PostedAnswer = Schema.Struct({
  ts: Schema.String,
  message: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
})

const decodeHead = Schema.decodeUnknownOption(
  Schema.Struct({
    ts: Schema.String,
    reply_count: Schema.optionalKey(Schema.Number),
    latest_reply: Schema.optionalKey(Schema.String),
  }),
)

/** What a message of a channel's history says of the thread it starts: none for one that does not read. */
export const headOf = (
  message: unknown,
): ReadonlyArray<{
  readonly ts: string
  readonly replies: number
  readonly lastReply: string | null
}> =>
  Option.toArray(decodeHead(message)).map(({ ts, reply_count, latest_reply }) => ({
    ts,
    replies: reply_count ?? 0,
    lastReply: latest_reply ?? null,
  }))

/**
 * The row of a channel I am in; `held` what the store has of it, kept where Slack says nothing;
 * `caughtUpAt`, until when it was read when I follow it, `null` when I do not.
 */
export const channelRowOf = (
  channel: typeof Channel.Type,
  held: ChannelRow | undefined,
  caughtUpAt: number | null,
): ChannelRow => ({
  name: channel.name,
  private: channel.is_private === true,
  shared: channel.is_ext_shared === true,
  followed: caughtUpAt !== null,
  lastTs: held?.lastTs ?? null,
  caughtUpAt,
})

/** The channels to ask for, by what the token may read: both while nobody knows. */
export const channelTypesOf = (scopes: ReadonlyArray<string>): string =>
  scopes.length > 0 && !scopes.includes("groups:read")
    ? "public_channel"
    : "public_channel,private_channel"

/** The scopes Slack says the token has (`X-OAuth-Scopes`). */
export const scopesOfHeader = (value: string | undefined): ReadonlyArray<string> =>
  (value ?? "")
    .split(",")
    .map((scope) => scope.trim())
    .filter((scope) => scope !== "")
