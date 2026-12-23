import { type Launchable, operationToolName, WorkspaceId } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { CHANNEL_KIND } from "./store.ts"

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
  /** When the run that proposed it started, epoch ms; once dismissed or sent, when I did. */
  at: Schema.Number,
  state: Schema.Literals(["proposed", "sent", "dismissed"]),
})
export type WatchReply = typeof WatchReply.Type

const between = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** How long a channel may be quiet, or gathered, before it is read: 10 s to an hour. */
const GatherMs = between(10_000, 60 * 60_000)

/** What I set of a channel I follow. */
export const WatchSettings = Schema.Struct({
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
})
export type WatchSettings = typeof WatchSettings.Type

/** Whether a channel is read at the latest once quiet: the core takes no rule otherwise. */
export const isRhythm = ({ quietMs, atMostMs }: Pick<WatchSettings, "quietMs" | "atMostMs">) =>
  quietMs <= atMostMs

/** The agent `name` among what can be launched. */
export const agentIn = (
  launchables: ReadonlyArray<Launchable>,
  name: string,
): Launchable | undefined =>
  launchables.find(({ subject }) => subject.kind === "agent" && subject.name === name)

/** The tool that replies in Slack, as a session has it. */
const REPLY_TOOL = operationToolName("slack.post_reply")

export type FollowProblem = "agentUnfit" | "agentReplies"

/**
 * Why `agent` cannot follow a channel, `null` when it can: it takes one, gives its brief back, and
 * never replies. It reads what anybody writes, and once I let one of its runs go I am behind it: the
 * core would put its replies in front of me, on a card, as those of a session of mine.
 */
export const followProblemOf = (
  agent: Pick<Launchable, "bindings" | "outputs" | "tools">,
): FollowProblem | null => {
  const isFit =
    agent.bindings.some(({ kind }) => kind === CHANNEL_KIND) &&
    agent.outputs.some(({ name }) => name === "summary")
  if (!isFit) return "agentUnfit"
  return agent.tools?.some((one) => operationToolName(one) === REPLY_TOOL) === true
    ? "agentReplies"
    : null
}

export const Watch = Schema.Struct({
  version: Schema.Literal(1),
  ...WatchSettings.fields,
  /** I paused it: what is written there launches nothing. */
  paused: Schema.optionalKey(Schema.Boolean),
  brief: Schema.NullOr(WatchBrief),
  replies: Schema.Array(WatchReply).check(Schema.isMaxLength(REPLIES_MAX)),
}).check(Schema.makeFilter((watch) => isRhythm(watch) || "quietMs is longer than atMostMs"))
export type Watch = typeof Watch.Type

/** A channel I follow, as its page shows it. */
export const WatchView = Schema.Struct({
  ...WatchSettings.fields,
  /** Its name, without the `#`; `null` for a channel I am no longer in. */
  name: Schema.NullOr(Schema.String),
  paused: Schema.Boolean,
  brief: Schema.NullOr(WatchBrief),
  /** How many messages, none of mine, are known to be written there since the brief was read to. */
  unread: Schema.Number,
  /** The newest first, those I sent or dismissed too. */
  replies: Schema.Array(
    Schema.Struct({
      ...WatchReply.fields,
      /** Someone wrote in its thread since its `at`. */
      moved: Schema.Boolean,
    }),
  ),
})
export type WatchView = typeof WatchView.Type

/** Every channel I follow, and the files that do not read. */
export const WatchesView = Schema.Struct({
  watches: Schema.Array(WatchView),
  unreadable: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      file: Schema.String,
      /** The detail, in English, for me to fix the file. */
      reason: Schema.String,
    }),
  ),
})
export type WatchesView = typeof WatchesView.Type
