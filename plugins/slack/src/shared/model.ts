import { Text } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** A Slack workspace, as Slack names it; its address is where a link to a message starts. */
export const Space = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  url: Schema.String,
})
export type Space = typeof Space.Type

/** Someone in the workspace: never an email. */
export const Person = Schema.Struct({ id: Schema.String, name: Schema.String })
export type Person = typeof Person.Type

/** A row of the kind `channel`: a channel I am in. */
export const ChannelRow = Schema.Struct({
  name: Schema.String,
  private: Schema.Boolean,
  /** Shared with another organization: what is written there comes from outside. */
  shared: Schema.Boolean,
  /** I follow it: it has a watch, and Claude may read it. */
  followed: Schema.Boolean,
  /** The `ts` of its last message heard; `null` before one is. */
  lastTs: Schema.NullOr(Schema.String),
  /**
   * For one I follow, when it was last read again, epoch ms: nothing written there before it was
   * missed. `null` for the others.
   */
  caughtUpAt: Schema.NullOr(Schema.Number),
})
export type ChannelRow = typeof ChannelRow.Type

/** A row of the kind `person`: someone the threads name. */
export const PersonRow = Schema.Struct({ name: Schema.String })
export type PersonRow = typeof PersonRow.Type

/**
 * A row of the kind `thread`: a thread that asks me something, or that I wrote in. A message
 * without a reply is a thread of one. Never a word of it.
 */
export const ThreadRow = Schema.Struct({
  channel: Schema.String,
  /** Who asked me something last; `null` while nobody did. */
  from: Schema.NullOr(Schema.String),
  /** The `ts` of the message that asked, and of the last I wrote there, asked or not. */
  askedTs: Schema.NullOr(Schema.String),
  answeredTs: Schema.NullOr(Schema.String),
  /** The `ts` of its last message heard. */
  lastTs: Schema.String,
  /** I wrote in it: what is replied there is for me. */
  wroteIn: Schema.Boolean,
  /** Its channel is shared with another organization. */
  outside: Schema.Boolean,
})
export type ThreadRow = typeof ThreadRow.Type

/** Whether the thread waits for me: someone asked, and I wrote nothing there since. */
export const isWaiting = (thread: ThreadRow): boolean =>
  thread.askedTs !== null && (thread.answeredTs === null || thread.answeredTs < thread.askedTs)

/** The id of the thread that starts at `ts` in `channel`: the row's, and a message's own too. */
export const threadIdOf = (channel: string, ts: string): string => `${channel}:${ts}`

/** The `ts` of the first message of a thread, from its id. */
export const tsOfThreadId = (id: string): string => id.slice(id.indexOf(":") + 1)

/** When a message was written, epoch ms: its `ts` is Slack's clock, in seconds. */
export const msOfTs = (ts: string): number => Math.round(Number(ts) * 1000)

/** The last moment of Slack's clock at `ms`, as the `ts` of a message is written. */
export const tsOfMs = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(6)

/** The page of a channel I follow. */
export const channelRoute = (channel: string): string => `/p/slack/channel/${channel}`

/** The page where I say how I follow a channel. */
export const channelSettingsRoute = (channel: string): string => `${channelRoute(channel)}/settings`

/** The page where I follow one more channel. */
export const FOLLOW_ROUTE = "/p/slack/follow"

/** The page of a thread. */
export const threadRoute = (id: string): string => `/p/slack/thread/${id}`

/**
 * The cursor's one row: where I am, who I am there, and until when Slack was heard.
 */
export const CursorRow = Schema.Struct({
  space: Space,
  me: Person,
  /** What the token may do, as Slack said it last. */
  scopes: Schema.Array(Schema.String),
  /**
   * When Slack was last heard on the live connection, epoch ms: nothing before it was missed.
   * `null` before the first time.
   */
  heardAt: Schema.NullOr(Schema.Number),
})
export type CursorRow = typeof CursorRow.Type

/** Whether Slack is connected, and as whom: tokens by whether they are there, never by a value. */
export const SlackState = Schema.Struct({
  /** The address both tokens are sent to, which the vault asks me to accept. */
  url: Schema.String,
  /** Whether each token is set; `true` too while the vault is locked, when nobody knows. */
  userToken: Schema.Boolean,
  appToken: Schema.Boolean,
  /** Where and who I am, once Slack said it; `null` before, and without the user token. */
  who: Schema.NullOr(Schema.Struct({ space: Space, me: Person })),
  /** What the token may do; none before Slack said it. */
  scopes: Schema.Array(Schema.String),
  /** The scopes the app needs and does not have. */
  missing: Schema.Array(Schema.String),
  /** I allowed Daive to post to Slack. */
  writes: Schema.Boolean,
})
export type SlackState = typeof SlackState.Type

/** Why a message is for me: it names me, or it replies in a thread I wrote in. */
export const FOR_ME = ["mentioned", "replied"] as const
export const ForMe = Schema.Literals(FOR_ME)
export type ForMe = typeof ForMe.Type

/** A message as it was heard: in memory only, never in a file. */
export const FeedMessage = Schema.Struct({
  /** `<channel>:<ts>`. */
  id: Schema.String,
  channel: Schema.String,
  ts: Schema.String,
  /** The thread it is in (`<channel>:<ts>` of its first message): its own id when it starts one. */
  thread: Schema.String,
  /** It replies in a thread, rather than being written in the channel. */
  reply: Schema.Boolean,
  /** Who wrote it, named by `Feed.people`; `null` when Slack does not say. */
  from: Schema.NullOr(Schema.String),
  /** The name an app wrote it under; `null` for a person's. */
  as: Schema.NullOr(Schema.String),
  mine: Schema.Boolean,
  /** An app wrote it. One written as me through an app is mine, not a bot's. */
  bot: Schema.Boolean,
  /** A direct message: only I see it, Claude never does. */
  direct: Schema.Boolean,
  forMe: Schema.NullOr(ForMe),
  /** As Slack writes it (its `mrkdwn`, its escapes kept). */
  text: Schema.String,
  /** The names of its files, which stay in Slack. */
  files: Schema.Array(Schema.String),
  edited: Schema.Boolean,
})
export type FeedMessage = typeof FeedMessage.Type

/** What the page shows of a channel beside a message. */
export const FeedChannel = Schema.Struct({
  name: Schema.String,
  private: Schema.Boolean,
  shared: Schema.Boolean,
  followed: Schema.Boolean,
})
export type FeedChannel = typeof FeedChannel.Type

/** A channel I am in, to pick from. */
export const JoinedChannel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  private: Schema.Boolean,
  shared: Schema.Boolean,
})
export type JoinedChannel = typeof JoinedChannel.Type

/** The messages kept in memory, at most: past it, a new one pushes the oldest out. */
export const MESSAGES_MAX = 500

/** What happens in Slack, as it happens. */
export const Feed = Schema.Struct({
  /** The newest first, by when they were written. */
  messages: Schema.Array(FeedMessage),
  /** The threads that wait for me, the last one asked first: also those of an earlier run. */
  waiting: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      channel: Schema.String,
      from: Schema.NullOr(Schema.String),
      askedTs: Schema.String,
    }),
  ),
  /**
   * When Slack may have been missed, the newest first, epoch ms: from the last time it was heard
   * until the connection opened again. Only the channels I follow were read again: the feed holds
   * no other message in between.
   */
  gaps: Schema.Array(Schema.Struct({ from: Schema.Number, to: Schema.Number })),
  /** The names known so far, by id: of who wrote, who is named, who waits. */
  people: Schema.Record(Schema.String, Schema.String),
  /**
   * The channels of `messages` and `waiting`, and those the messages name, by id. A direct message
   * has none, nor has a channel I am not in.
   */
  channels: Schema.Record(Schema.String, FeedChannel),
})
export type Feed = typeof Feed.Type

/**
 * Where a thread stands: it waits for me, I answered it, or nobody asks me anything there. The
 * most urgent first.
 */
export const THREAD_STATES = ["waiting", "answered", "quiet"] as const
export const ThreadState = Schema.Literals(THREAD_STATES)
export type ThreadState = typeof ThreadState.Type

export const stateOf = (thread: ThreadRow | undefined): ThreadState =>
  thread === undefined || thread.askedTs === null
    ? "quiet"
    : isWaiting(thread)
      ? "waiting"
      : "answered"

/** A thread as its page shows it: its words are in memory only. */
export const ThreadView = Schema.Struct({
  id: Schema.String,
  channel: Schema.String,
  /**
   * It is one Claude may read: of a channel I follow, waiting for me, or opened by its link. One
   * that never was while the page shows is not read, and has no message.
   */
  open: Schema.Boolean,
  state: ThreadState,
  /** Who asks me something there, named by `people`. */
  from: Schema.NullOr(Schema.String),
  /** The oldest first; its first message, and the last ones of a long one. */
  messages: Schema.Array(FeedMessage),
  /** Its messages not in `messages`, by those read. */
  leftOut: Schema.Number,
  /** When Slack was last asked for it, epoch ms; `null` before the first time. */
  readAt: Schema.NullOr(Schema.Number),
  /** Why it could not be read the last time. */
  problem: Schema.NullOr(Text),
  people: Feed.fields.people,
  channels: Feed.fields.channels,
})
export type ThreadView = typeof ThreadView.Type
