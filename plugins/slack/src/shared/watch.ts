import { WorkspaceId } from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * A channel I follow: one file per channel in the plugin's data (`watches/<channel>.json`), never
 * in git, since it names private channels and holds what Claude wrote for me.
 */

/** The replies kept in a watch, at most. */
export const REPLIES_MAX = 20

/** What Claude keeps up to date of the channel. */
export const WatchBrief = Schema.Struct({
  /** Markdown. */
  text: Schema.String,
  /** The brief before it; `null` for the first one. */
  before: Schema.NullOr(Schema.String),
  /** When it was written, epoch ms, and by which run. */
  at: Schema.Number,
  run: Schema.String,
  /** What was written since then is still to be read, epoch ms: when that run started. */
  readTo: Schema.Number,
})
export type WatchBrief = typeof WatchBrief.Type

/** A reply Claude proposes, which only I send. */
export const WatchReply = Schema.Struct({
  id: Schema.String,
  /** The thread it answers: `<channel>:<ts>` of its first message. */
  thread: Schema.String,
  body: Schema.String,
  why: Schema.String,
  at: Schema.Number,
  state: Schema.Literals(["proposed", "sent", "dismissed"]),
})
export type WatchReply = typeof WatchReply.Type

const between = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** How long a channel may be quiet, or gathered, before it is read: 10 s to an hour. */
const GatherMs = between(10_000, 60 * 60_000)

export const Watch = Schema.Struct({
  version: Schema.Literal(1),
  /** Its id in Slack: a direct message is never followed. */
  channel: Schema.String.check(Schema.isPattern(/^[CG][A-Z0-9]{1,40}$/)),
  /** The name of the agent that reads it. */
  agent: Schema.String,
  /** The folder the agent works in. */
  workspace: WorkspaceId,
  /** It is read once quiet for this long, and at the latest this long after the first message. */
  quietMs: GatherMs,
  atMostMs: GatherMs,
  /** At most this many times a day. */
  perDay: between(1, 100),
  brief: Schema.NullOr(WatchBrief),
  replies: Schema.Array(WatchReply).check(Schema.isMaxLength(REPLIES_MAX)),
})
export type Watch = typeof Watch.Type
